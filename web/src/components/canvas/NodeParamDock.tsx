import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Check,
  ChevronDown,
  Link2,
  MoreHorizontal,
  Palette,
  Search,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { MATERIAL_CATEGORY_TABS, OFFICIAL_MATERIAL_PRESETS, QUICK_PROMPT_TEMPLATES } from '@shared/material-presets';
import { computeEstimatedCostUsd, getCostSavingsBadge } from '@shared/model-presets';
import type {
  AspectRatio,
  CanvasNode,
  MaterialCategory,
  MaterialPreset,
  ModelDescriptor,
  ModelModality,
  NodeStylePresets,
} from '@shared/types';
import { useAppStore } from '@/store/useAppStore';

type DockPopover =
  | null
  | { kind: 'preset'; category: MaterialCategory }
  | { kind: 'canvas-ref' }
  | { kind: 'characters' }
  | { kind: 'quick-prompts' }
  | { kind: 'more' }
  | { kind: 'models' }
  | { kind: 'modes' }
  | { kind: 'params' }
  | { kind: 'at-ref' };

interface NodeParamDockProps {
  node: CanvasNode;
  anchorStyle?: React.CSSProperties;
}

function getModalityForNode(type: CanvasNode['type']): ModelModality {
  if (type === 'image') return 'image';
  if (type === 'video') return 'video';
  if (type === 'audio') return 'audio';
  return 'text';
}

export const NodeParamDock: React.FC<NodeParamDockProps> = ({ node, anchorStyle }) => {
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const canvas = useAppStore((s) => s.getActiveCanvas());
  const models = useAppStore((s) => s.models);
  const userPresets = useAppStore((s) => s.userPresets);
  const projectAssets = useAppStore((s) => s.projectAssets);
  const updateNode = useAppStore((s) => s.updateNode);
  const connectNodes = useAppStore((s) => s.connectNodes);
  const runNode = useAppStore((s) => s.runNode);
  const stitchCanvas = useAppStore((s) => s.stitchCanvas);
  const uploadAsset = useAppStore((s) => s.uploadAsset);
  const pushToast = useAppStore((s) => s.pushToast);

  const [openPop, setOpenPop] = useState<DockPopover>(null);
  const [showNegative, setShowNegative] = useState(Boolean(node.data.negativePrompt));
  const [modelTab, setModelTab] = useState<ModelModality>(() => getModalityForNode(node.type));
  const [modelSearch, setModelSearch] = useState('');
  const [atQuery, setAtQuery] = useState('');

  const uploadRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openPop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenPop(null);
      }
    };
    const onOutside = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenPop(null);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onOutside);
    };
  }, [openPop]);

  const isZh = locale === 'zh-CN';
  const allPresets = useMemo(() => [...userPresets, ...OFFICIAL_MATERIAL_PRESETS], [userPresets]);
  const isRunning = node.data.status === 'running' || node.data.status === 'queued';

  const currentModel = useMemo(
    () => models.find((m) => m.id === node.data.model),
    [models, node.data.model],
  );

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return models.filter((m) => {
      if (m.modality !== modelTab) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [models, modelTab, modelSearch]);

  const modeOptions = useMemo(() => {
    if (node.type === 'video') {
      return [
        { id: 'text-to-video', label: isZh ? '文生视频' : 'Text to Video' },
        { id: 'image-to-video', label: isZh ? '首帧生视频' : 'First Frame' },
        { id: 'first-last-frame', label: isZh ? '首尾帧' : 'First & Last' },
        { id: 'reference-to-video', label: isZh ? '参考生视频' : 'Reference Video' },
        { id: 'lipsync', label: isZh ? '唇形同步' : 'Lip-Sync' },
        { id: 'video-extend', label: isZh ? '视频续写' : 'Video Extend' },
        { id: 'upscale', label: isZh ? '高清放大' : 'HD Upscale' },
      ];
    }
    if (node.type === 'image') {
      return [
        { id: 'text-to-image', label: isZh ? '文生图' : 'Text to Image' },
        { id: 'image-to-image', label: isZh ? '图生图 / 编辑' : 'Image Edit' },
        { id: 'upscale', label: isZh ? '高清放大' : 'HD Upscale' },
      ];
    }
    if (node.type === 'audio') {
      return [
        { id: 'text-to-speech', label: isZh ? '语音配音 TTS' : 'Voiceover TTS' },
        { id: 'text-to-sfx', label: isZh ? '场景音效 SFX' : 'Sound FX' },
        { id: 'text-to-music', label: isZh ? '背景音乐 BGM' : 'Music BGM' },
      ];
    }
    return [
      { id: 'chat', label: isZh ? '文本生成' : 'Text Gen' },
      { id: 'director', label: isZh ? '分镜导演' : 'Director' },
    ];
  }, [node.type, isZh]);

  const handleSelectMode = (modeId: string) => {
    const patch: Partial<CanvasNode['data']> = { mode: modeId };
    const supportsMode = currentModel?.supportedModes?.includes(modeId);
    if (!supportsMode) {
      if (modeId === 'lipsync') patch.model = 'veed/lipsync';
      else if (modeId === 'video-extend') patch.model = 'alibaba/happywan/video-extend';
      else if (modeId === 'reference-to-video') patch.model = 'minimax/h3-fast/reference-to-video';
      else if (modeId === 'first-last-frame') patch.model = 'black-forest-labs/flux-3/first-last-frame-to-video';
      else if (modeId === 'upscale') {
        patch.model = node.type === 'image' ? 'atlascloud/image-upscaler' : 'atlascloud/video-upscaler';
      } else if (modeId === 'text-to-sfx') {
        patch.model = 'elevenlabs/sfx-v3/text-to-sound-effects';
        patch.audioTrackKind = 'sfx';
      } else if (modeId === 'text-to-music') {
        patch.model = 'minimax/music-3.0';
        patch.audioTrackKind = 'bgm';
      } else if (modeId === 'text-to-speech') {
        patch.model = 'google/gemini-2.5-flash-tts';
        patch.audioTrackKind = 'voiceover';
      }
    }
    updateNode(node.id, patch);
    setOpenPop(null);
  };

  const currentModeLabel =
    modeOptions.find((m) => m.id === node.data.mode)?.label ?? modeOptions[0]?.label ?? '';

  const estimatedCost = useMemo(() => {
    if (!node.data.model) return 0;
    return computeEstimatedCostUsd(node.data.model, { durationSec: node.data.durationSec ?? 5 });
  }, [node.data.model, node.data.durationSec]);

  const applyMaterialPreset = (preset: MaterialPreset) => {
    const nextPresets: NodeStylePresets = { ...(node.data.presets ?? {}) };
    if (preset.category === 'style') nextPresets.styleId = preset.id;
    if (preset.category === 'palette') nextPresets.paletteId = preset.id;
    if (preset.category === 'composition') nextPresets.compositionId = preset.id;
    if (preset.category === 'rhythm') nextPresets.rhythmId = preset.id;
    if (preset.category === 'camera') nextPresets.cameraId = preset.id;
    if (preset.category === 'character') {
      const prev = nextPresets.characterIds ?? [];
      nextPresets.characterIds = prev.includes(preset.id)
        ? prev.filter((id) => id !== preset.id)
        : [...prev, preset.id];
    }

    const prevPrompt = (node.data.prompt ?? '').trim();
    const nextPrompt = prevPrompt.includes(preset.promptSnippet)
      ? prevPrompt
      : prevPrompt
        ? `${prevPrompt}, ${preset.promptSnippet}`
        : preset.promptSnippet;

    updateNode(node.id, {
      presets: nextPresets,
      prompt: nextPrompt,
      ...(preset.aspectHint ? { aspectRatio: preset.aspectHint } : {}),
    });
    setOpenPop(null);
  };

  const handleUploadToNode = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeProjectId) return;
    try {
      const uploaded = [];
      for (const f of Array.from(files)) {
        const asset = await uploadAsset(activeProjectId, f, { role: 'reference' });
        uploaded.push(asset);
      }
      const prevInputs = node.data.inputAssets ?? [];
      updateNode(node.id, { inputAssets: [...prevInputs, ...uploaded] });
      pushToast(isZh ? `已添加 ${uploaded.length} 个参考素材` : `Attached ${uploaded.length} asset(s)`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  };

  const insertReference = (refText: string, connectNodeId?: string) => {
    const prev = node.data.prompt ?? '';
    const cleaned = prev.endsWith(`@${atQuery}`) ? prev.slice(0, prev.length - (`@${atQuery}`).length) : prev;
    const spacer = cleaned && !cleaned.endsWith(' ') ? ' ' : '';
    updateNode(node.id, { prompt: `${cleaned}${spacer}${refText} ` });
    if (connectNodeId && connectNodeId !== node.id) {
      connectNodes(connectNodeId, node.id);
    }
    setOpenPop(null);
    setAtQuery('');
    textareaRef.current?.focus();
  };

  const handlePromptChange = (val: string) => {
    updateNode(node.id, { prompt: val });
    const match = val.match(/@([^\s@]{0,20})$/);
    if (match) {
      setAtQuery(match[1]);
      setOpenPop({ kind: 'at-ref' });
    } else if (openPop?.kind === 'at-ref') {
      setOpenPop(null);
    }
  };

  const handleRun = () => {
    if (node.type === 'editor') {
      void stitchCanvas({ nodeId: node.id, aspectRatio: node.data.aspectRatio ?? '9:16' });
      return;
    }
    void runNode(node.id);
  };

  const visualPresetTabs = MATERIAL_CATEGORY_TABS.filter((t) => t.id !== 'character');
  const otherNodes = (canvas?.nodes ?? []).filter((n) => n.id !== node.id);
  const assets = activeProjectId ? projectAssets[activeProjectId] ?? [] : [];

  return (
    <div
      ref={dockRef}
      className="otv-param-dock-wrap nowheel"
      style={anchorStyle}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="otv-param-dock">
        {/* Top Row: 5 Visual Preset Chips */}
        <div className="otv-dock-row">
          <div className="otv-dock-chip-group">
            {visualPresetTabs.map((tab) => {
              const activeId =
                tab.id === 'style'
                  ? node.data.presets?.styleId
                  : tab.id === 'palette'
                    ? node.data.presets?.paletteId
                    : tab.id === 'composition'
                      ? node.data.presets?.compositionId
                      : tab.id === 'rhythm'
                        ? node.data.presets?.rhythmId
                        : node.data.presets?.cameraId;
              const activePreset = activeId ? allPresets.find((p) => p.id === activeId) : undefined;
              const isOpen = openPop?.kind === 'preset' && openPop.category === tab.id;
              return (
                <div key={tab.id} className="otv-popover-anchor">
                  <Button
                    type="button"
                    variant="plain"
                    className={cn('otv-chip', activePreset && 'active')}
                    onClick={() => setOpenPop(isOpen ? null : { kind: 'preset', category: tab.id })}
                  >
                    <Palette size={12} aria-hidden="true" />
                    <span>{activePreset ? (isZh ? activePreset.name : activePreset.nameEn) : isZh ? tab.label : tab.labelEn}</span>
                    <ChevronDown size={11} aria-hidden="true" />
                  </Button>

                  {isOpen && (
                    <div className="otv-popover otv-dock-popover">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {allPresets
                          .filter((p) => p.category === tab.id)
                          .map((preset) => (
                            <Button
                              key={preset.id}
                              type="button"
                              variant="plain"
                              className={cn('otv-mention-item', activeId === preset.id && 'active')}
                              onClick={() => applyMaterialPreset(preset)}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                                <span style={{ fontWeight: 600 }}>{isZh ? preset.name : preset.nameEn}</span>
                                <span className="otv-subtle" style={{ fontSize: 11 }}>{preset.description}</span>
                              </div>
                              {activeId === preset.id && <Check size={13} aria-hidden="true" />}
                            </Button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <span className="otv-subtle" style={{ fontSize: 11 }}>
            {node.data.label}
          </span>
        </div>

        {/* Action Toolbar */}
        <div className="otv-dock-row">
          <div className="otv-dock-chip-group">
            <input
              ref={uploadRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*"
              style={{ display: 'none' }}
              onChange={(e) => void handleUploadToNode(e.target.files)}
            />
            <Button type="button" variant="plain" className="otv-chip" onClick={() => uploadRef.current?.click()}>
              <Upload size={12} aria-hidden="true" />
              <span>{isZh ? '+ 上传' : '+ Upload'}</span>
            </Button>

            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-chip"
                onClick={() => setOpenPop(openPop?.kind === 'canvas-ref' ? null : { kind: 'canvas-ref' })}
              >
                <Link2 size={12} aria-hidden="true" />
                <span>{isZh ? '画布参考' : 'Canvas Ref'}</span>
              </Button>
              {openPop?.kind === 'canvas-ref' && (
                <div className="otv-popover otv-dock-popover">
                  <div style={{ fontSize: 11.5, fontWeight: 600, padding: '4px 6px' }}>
                    {isZh ? '连接画布节点为输入参考' : 'Connect Canvas Node as Reference'}
                  </div>
                  {otherNodes.length === 0 ? (
                    <div className="otv-subtle" style={{ fontSize: 11.5, padding: '6px' }}>
                      {isZh ? '画布暂无其他节点' : 'No other nodes'}
                    </div>
                  ) : (
                    otherNodes.map((n) => (
                      <Button
                        key={n.id}
                        type="button"
                        variant="plain"
                        className="otv-mention-item"
                        onClick={() => insertReference(`@[${n.data.label}]`, n.id)}
                      >
                        <span>{n.data.label}</span>
                        <span className="otv-badge">{n.type}</span>
                      </Button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-chip"
                onClick={() => setOpenPop(openPop?.kind === 'characters' ? null : { kind: 'characters' })}
              >
                <Users size={12} aria-hidden="true" />
                <span>{isZh ? '角色库' : 'Characters'}</span>
              </Button>
              {openPop?.kind === 'characters' && (
                <div className="otv-popover otv-dock-popover">
                  {allPresets
                    .filter((p) => p.category === 'character')
                    .map((char) => (
                      <Button
                        key={char.id}
                        type="button"
                        variant="plain"
                        className="otv-mention-item"
                        onClick={() => applyMaterialPreset(char)}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ fontWeight: 600 }}>{isZh ? char.name : char.nameEn}</span>
                          <span className="otv-subtle" style={{ fontSize: 11 }}>{char.description}</span>
                        </div>
                      </Button>
                    ))}
                </div>
              )}
            </div>

            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-chip"
                onClick={() => setOpenPop(openPop?.kind === 'quick-prompts' ? null : { kind: 'quick-prompts' })}
              >
                <Sparkles size={12} aria-hidden="true" />
                <span>{isZh ? '预设提示词' : 'Quick Prompts'}</span>
              </Button>
              {openPop?.kind === 'quick-prompts' && (
                <div className="otv-popover otv-dock-popover">
                  {QUICK_PROMPT_TEMPLATES.map((tpl) => (
                    <Button
                      key={tpl.id}
                      type="button"
                      variant="plain"
                      className="otv-mention-item"
                      onClick={() => {
                        updateNode(node.id, { prompt: tpl.prompt });
                        setOpenPop(null);
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ fontWeight: 600 }}>{tpl.label}</span>
                        <span className="otv-subtle" style={{ fontSize: 11 }}>{tpl.prompt.slice(0, 60)}...</span>
                      </div>
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-chip"
                onClick={() => setOpenPop(openPop?.kind === 'more' ? null : { kind: 'more' })}
              >
                <MoreHorizontal size={12} aria-hidden="true" />
                <span>{isZh ? '更多' : 'More'}</span>
              </Button>
              {openPop?.kind === 'more' && (
                <div className="otv-popover otv-dock-popover otv-dock-popover-right" style={{ padding: 10 }}>
                  <div className="otv-form-stack" style={{ gap: 8 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={showNegative}
                        onChange={(e) => setShowNegative(e.target.checked)}
                      />
                      <span>{isZh ? '显示负向提示词' : 'Show Negative Prompt'}</span>
                    </label>
                    <div className="otv-form-row">
                      <span className="otv-muted" style={{ fontSize: 11.5 }}>{isZh ? '随机种子' : 'Seed'}</span>
                      <input
                        type="number"
                        className="otv-input"
                        style={{ width: 120 }}
                        placeholder="Auto"
                        value={node.data.seed ?? ''}
                        onChange={(e) =>
                          updateNode(node.id, { seed: e.target.value ? Number(e.target.value) : undefined })
                        }
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <Button
            type="button"
            variant="plain"
            className="otv-chip"
            onClick={() => setOpenPop(openPop?.kind === 'at-ref' ? null : { kind: 'at-ref' })}
            title={isZh ? '插入 @ 节点或资产引用' : 'Insert @ reference'}
          >
            <AtSign size={12} aria-hidden="true" />
            <span>{isZh ? '@引用' : '@Ref'}</span>
          </Button>
        </div>

        {/* Prompt Textarea + @ Reference Popover */}
        <div style={{ position: 'relative' }}>
          <textarea
            ref={textareaRef}
            className="otv-textarea"
            rows={2}
            value={node.data.prompt ?? ''}
            onChange={(e) => handlePromptChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleRun();
              }
            }}
            placeholder={
              isZh
                ? '输入生成提示词，输入 @ 引用画布节点或本地资产（Cmd/Ctrl+Enter 立即生成）...'
                : 'Enter prompt, type @ to reference canvas nodes or assets (Cmd/Ctrl+Enter to run)...'
            }
            style={{ fontSize: 12.5, padding: '8px 11px', minHeight: 54 }}
          />

          {openPop?.kind === 'at-ref' && (
            <div className="otv-popover otv-mention-popover">
              <div style={{ fontSize: 11, fontWeight: 600, padding: '4px 6px' }} className="otv-subtle">
                {isZh ? '画布节点 & 本地资产引用' : 'Canvas Nodes & Assets'}
              </div>
              {otherNodes
                .filter((n) => !atQuery || n.data.label.toLowerCase().includes(atQuery.toLowerCase()))
                .map((n) => (
                  <Button
                    key={n.id}
                    type="button"
                    variant="plain"
                    className="otv-mention-item"
                    onClick={() => insertReference(`@[${n.data.label}]`, n.id)}
                  >
                    <span>@{n.data.label}</span>
                    <span className="otv-badge">{n.type}</span>
                  </Button>
                ))}
              {assets
                .filter((a) => !atQuery || a.name.toLowerCase().includes(atQuery.toLowerCase()))
                .slice(0, 6)
                .map((a) => (
                  <Button
                    key={a.relativePath}
                    type="button"
                    variant="plain"
                    className="otv-mention-item"
                    onClick={() => insertReference(`@[${a.name}]`)}
                  >
                    <span>@{a.name}</span>
                    <span className="otv-badge otv-badge-cyan">{a.kind}</span>
                  </Button>
                ))}
            </div>
          )}
        </div>

        {showNegative && (
          <input
            type="text"
            className="otv-input"
            value={node.data.negativePrompt ?? ''}
            onChange={(e) => updateNode(node.id, { negativePrompt: e.target.value })}
            placeholder={isZh ? '负向提示词（例如：低画质、畸形手指、水印）...' : 'Negative prompt (e.g. blurry, watermark)...'}
          />
        )}

        {/* Bottom Parameter Bar (32px control parity) */}
        <div className="otv-dock-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {/* Model Picker */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => {
                  setModelTab(getModalityForNode(node.type));
                  setOpenPop(openPop?.kind === 'models' ? null : { kind: 'models' });
                }}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>{currentModel?.displayName ?? node.data.model ?? (isZh ? '选择模型' : 'Model')}</span>
                {currentModel?.priceLabel && (
                  <span className="otv-badge otv-badge-gold" style={{ height: 18, fontSize: 10 }}>
                    {currentModel.priceLabel}
                  </span>
                )}
                <ChevronDown size={12} aria-hidden="true" />
              </Button>

              {openPop?.kind === 'models' && (
                <div className="otv-popover otv-dock-popover" style={{ width: 340, maxWidth: '85vw', padding: 10 }}>
                  <div className="otv-seg-tabs" style={{ marginBottom: 8 }}>
                    {(
                      [
                        { id: 'text', label: isZh ? '文本' : 'Text' },
                        { id: 'image', label: isZh ? '图片' : 'Image' },
                        { id: 'video', label: isZh ? '视频' : 'Video' },
                        { id: 'audio', label: isZh ? '音频' : 'Audio' },
                      ] as const
                    ).map((m) => (
                      <Button
                        key={m.id}
                        type="button"
                        variant="plain"
                        className={cn('otv-seg-tab', modelTab === m.id && 'active')}
                        onClick={() => setModelTab(m.id)}
                      >
                        {m.label}
                      </Button>
                    ))}
                  </div>

                  <div className="otv-search-wrap" style={{ marginBottom: 8 }}>
                    <Search size={13} className="otv-subtle" />
                    <input
                      type="text"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder={isZh ? '搜索 H3 / HappyWan / Nano Banana...' : 'Search models...'}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                    {filteredModels.map((m: ModelDescriptor) => {
                      const savings = getCostSavingsBadge(m.costTier, m.priceUsd, m.modality);
                      const active = m.id === node.data.model;
                      return (
                        <Button
                          key={m.id}
                          type="button"
                          variant="plain"
                          className={cn('otv-mention-item', active && 'active')}
                          onClick={() => {
                            updateNode(node.id, { model: m.id, providerId: m.providerId });
                            setOpenPop(null);
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                            <span style={{ fontWeight: 600 }}>{m.displayName}</span>
                            <span className="otv-subtle" style={{ fontSize: 10.5 }}>{m.id}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                            {savings && (
                              <span className="otv-badge otv-badge-success" style={{ height: 18, fontSize: 10 }}>
                                {savings}
                              </span>
                            )}
                            {m.priceLabel && (
                              <span className="otv-badge otv-badge-gold" style={{ height: 18, fontSize: 10 }}>
                                {m.priceLabel}
                              </span>
                            )}
                          </div>
                        </Button>
                      );
                    })}
                  </div>
                  {modelTab === 'video' && !filteredModels.some((m) => m.providerId === 'local-minimax-h3') && (
                    <div
                      style={{
                        marginTop: 'var(--od-space-8)',
                        paddingTop: 'var(--od-space-8)',
                        borderTop: '1px solid var(--otv-border-subtle)',
                      }}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        style={{ width: '100%', justifyContent: 'space-between', fontSize: 'var(--od-text-xs)' }}
                        onClick={() => {
                          setOpenPop(null);
                          useAppStore.getState().openSettings('local-h3');
                        }}
                      >
                        <span>
                          {isZh ? '本地免费 MiniMax H3 ($0/s)' : 'Local Free MiniMax H3 ($0/s)'}
                        </span>
                        <span style={{ opacity: 0.75 }}>
                          {isZh ? '去启动 / 查看进度 →' : 'Setup / Status →'}
                        </span>
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Mode Picker */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => setOpenPop(openPop?.kind === 'modes' ? null : { kind: 'modes' })}
              >
                <span>{currentModeLabel}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </Button>
              {openPop?.kind === 'modes' && (
                <div className="otv-popover otv-dock-popover" style={{ minWidth: 180 }}>
                  {modeOptions.map((m) => (
                    <Button
                      key={m.id}
                      type="button"
                      variant="plain"
                      className={cn('otv-mention-item', node.data.mode === m.id && 'active')}
                      onClick={() => handleSelectMode(m.id)}
                    >
                      <span>{m.label}</span>
                      {node.data.mode === m.id && <Check size={13} aria-hidden="true" />}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            {/* Aspect / Resolution / Duration / Audio Popover */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                icon={<SlidersHorizontal size={13} aria-hidden="true" />}
                onClick={() => setOpenPop(openPop?.kind === 'params' ? null : { kind: 'params' })}
              >
                <span>
                  {node.data.aspectRatio ?? '9:16'}
                  {node.type === 'video' || node.type === 'image' ? ` · ${(node.data.resolution ?? '720p').toUpperCase()}` : ''}
                  {node.type === 'video' ? ` · ${node.data.durationSec ?? 5}s` : ''}
                </span>
              </Button>

              {openPop?.kind === 'params' && (
                <div className="otv-popover otv-dock-popover" style={{ width: 290, padding: 12 }}>
                  <div className="otv-form-stack" style={{ gap: 10 }}>
                    <div>
                      <div className="otv-subtle" style={{ fontSize: 11, marginBottom: 4 }}>
                        {isZh ? '画幅比例' : 'Aspect Ratio'}
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {(['auto', '9:16', '16:9', '1:1'] as AspectRatio[]).map((ar) => (
                          <Button
                            key={ar}
                            type="button"
                            variant="plain"
                            className={cn('otv-chip', node.data.aspectRatio === ar && 'active')}
                            onClick={() => updateNode(node.id, { aspectRatio: ar })}
                          >
                            {ar === 'auto' ? (isZh ? '自适应' : 'Auto') : ar}
                          </Button>
                        ))}
                      </div>
                    </div>

                    {(node.type === 'image' || node.type === 'video') && (
                      <div>
                        <div className="otv-subtle" style={{ fontSize: 11, marginBottom: 4 }}>
                          {isZh ? '输出分辨率' : 'Resolution'}
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {(['720p', '1080p', '2k'] as const).map((res) => (
                            <Button
                              key={res}
                              type="button"
                              variant="plain"
                              className={cn('otv-chip', node.data.resolution === res && 'active')}
                              onClick={() => updateNode(node.id, { resolution: res })}
                            >
                              {res.toUpperCase()}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}

                    {node.type === 'video' && (
                      <>
                        <div>
                          <div className="otv-subtle" style={{ fontSize: 11, marginBottom: 4 }}>
                            {isZh ? '片段时长' : 'Duration'}
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {[4, 5, 8, 10].map((sec) => (
                              <Button
                                key={sec}
                                type="button"
                                variant="plain"
                                className={cn('otv-chip', (node.data.durationSec ?? 5) === sec && 'active')}
                                onClick={() => updateNode(node.id, { durationSec: sec })}
                              >
                                {sec}s
                              </Button>
                            ))}
                          </div>
                        </div>

                        <div className="otv-form-row">
                          <span style={{ fontSize: 12 }}>{isZh ? '生成原生声音' : 'Generate Audio'}</span>
                          <Button
                            type="button"
                            variant="plain"
                            className={cn('otv-chip', node.data.generateAudio && 'active')}
                            onClick={() => updateNode(node.id, { generateAudio: !node.data.generateAudio })}
                          >
                            {node.data.generateAudio ? (
                              <Volume2 size={12} aria-hidden="true" />
                            ) : (
                              <VolumeX size={12} aria-hidden="true" />
                            )}
                            <span>{node.data.generateAudio ? (isZh ? '开启' : 'On') : isZh ? '关闭' : 'Off'}</span>
                          </Button>
                        </div>
                      </>
                    )}

                    {node.type === 'audio' && (
                      <>
                        <div>
                          <div className="otv-subtle" style={{ fontSize: 11, marginBottom: 4 }}>
                            {isZh ? '音轨类型' : 'Audio Track'}
                          </div>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {(
                              [
                                { id: 'voiceover', label: isZh ? '人声对白' : 'Voiceover' },
                                { id: 'bgm', label: isZh ? '背景音乐' : 'BGM' },
                                { id: 'sfx', label: isZh ? '场景音效' : 'SFX' },
                              ] as const
                            ).map((tk) => (
                              <Button
                                key={tk.id}
                                type="button"
                                variant="plain"
                                className={cn('otv-chip', (node.data.audioTrackKind ?? 'voiceover') === tk.id && 'active')}
                                onClick={() => updateNode(node.id, { audioTrackKind: tk.id })}
                              >
                                {tk.label}
                              </Button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <div className="otv-subtle" style={{ fontSize: 11, marginBottom: 4 }}>
                            {isZh ? '配音音色' : 'Speaker Voice'}
                          </div>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {['Zephyr', 'Puck', 'Kore', 'Fenrir', 'Aoede'].map((v) => (
                              <Button
                                key={v}
                                type="button"
                                variant="plain"
                                className={cn('otv-chip', (node.data.voiceId ?? node.data.speakerVoice ?? 'Zephyr') === v && 'active')}
                                onClick={() => updateNode(node.id, { voiceId: v, speakerVoice: v })}
                              >
                                {v}
                              </Button>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            size="lg"
            loading={isRunning}
            icon={isRunning ? undefined : <Zap size={14} aria-hidden="true" />}
            onClick={handleRun}
          >
            <span>
              {node.type === 'editor'
                ? isZh
                  ? '合并导出'
                  : 'Stitch'
                : isZh
                  ? '生成'
                  : 'Generate'}
              {estimatedCost > 0 ? ` ~$${estimatedCost.toFixed(3)}` : ''}
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
};
