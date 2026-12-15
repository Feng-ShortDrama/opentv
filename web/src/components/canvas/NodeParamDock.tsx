import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Check,
  ChevronDown,
  Palette,
  Search,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { IconButton } from 'open-design-ui/icon-button';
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
  | { kind: 'presets' }
  | { kind: 'models' }
  | { kind: 'modes' }
  | { kind: 'params' }
  | { kind: 'at-ref' };

type PresetDrawerTab = MaterialCategory | 'prompts' | 'advanced';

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
  const [presetTab, setPresetTab] = useState<PresetDrawerTab>('style');
  const [showNegative, setShowNegative] = useState(Boolean(node.data.negativePrompt));
  const [modelTab, setModelTab] = useState<ModelModality>(() => getModalityForNode(node.type));
  const [modelSearch, setModelSearch] = useState('');
  const [atQuery, setAtQuery] = useState('');

  const uploadRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFocusPrompt = (ev: Event) => {
      const detail = (ev as CustomEvent<{ nodeId?: string }>).detail;
      if (detail?.nodeId && detail.nodeId !== node.id) return;
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus();
      const len = ta.value.length;
      ta.setSelectionRange(len, len);
    };
    window.addEventListener('opentv:focus-dock-prompt', onFocusPrompt);
    return () => window.removeEventListener('opentv:focus-dock-prompt', onFocusPrompt);
  }, [node.id]);

  useEffect(() => {
    if (!openPop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpenPop(null);
      }
    };
    const onOutside = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenPop(null);
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    window.addEventListener('mousedown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true });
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

  const otherNodes = (canvas?.nodes ?? []).filter((n) => n.id !== node.id);
  const assets = activeProjectId ? projectAssets[activeProjectId] ?? [] : [];

  const activePresetBadges = useMemo(() => {
    const p = node.data.presets;
    if (!p) return [];
    const ids = [
      p.styleId,
      p.paletteId,
      p.compositionId,
      p.rhythmId,
      p.cameraId,
      ...(p.characterIds ?? []),
    ].filter((id): id is string => Boolean(id));
    return ids
      .map((id) => allPresets.find((item) => item.id === id))
      .filter((item): item is MaterialPreset => Boolean(item));
  }, [node.data.presets, allPresets]);

  return (
    <div
      ref={dockRef}
      className="otv-param-dock-wrap nowheel"
      style={anchorStyle}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="otv-param-dock">
        <input
          ref={uploadRef}
          type="file"
          multiple
          accept="image/*,video/*,audio/*"
          style={{ display: 'none' }}
          onChange={(e) => void handleUploadToNode(e.target.files)}
        />

        {/* Optional slim active-preset strip (hidden unless user applied a preset) */}
        {activePresetBadges.length > 0 && (
          <div className="otv-dock-row">
            <div className="otv-dock-chip-group">
              {activePresetBadges.map((preset) => (
                <span key={preset.id} className="otv-badge otv-badge-accent" style={{ height: 22 }}>
                  {isZh ? preset.name : preset.nameEn}
                </span>
              ))}
              <IconButton
                type="button"
                variant="ghost"
                size="sm"
                title={isZh ? '清除已选预设' : 'Clear presets'}
                aria-label={isZh ? '清除已选预设' : 'Clear presets'}
                icon={<X size={11} aria-hidden="true" />}
                onClick={() => updateNode(node.id, { presets: {} })}
              />
            </div>
            <span className="otv-subtle" style={{ fontSize: 11 }}>
              {node.data.label}
            </span>
          </div>
        )}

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
                ? '描述画面、镜头或台词，输入 @ 引用节点/资产（Cmd/Ctrl+Enter 生成）...'
                : 'Describe shot, scene, or type @ to reference nodes/assets (Cmd/Ctrl+Enter to run)...'
            }
            style={{ fontSize: 12.5, padding: '8px 10px', minHeight: 50 }}
          />

          {openPop?.kind === 'at-ref' && (
            <div className="otv-popover otv-glass-menu otv-mention-popover">
              <div style={{ fontSize: 11, fontWeight: 600, padding: '4px 6px' }} className="otv-subtle">
                {isZh ? '画布节点 & 本地资产引用' : 'Canvas Nodes & Assets'}
              </div>
              {otherNodes.length === 0 && assets.length === 0 && (
                <div className="otv-subtle" style={{ fontSize: 11.5, padding: '6px 8px' }}>
                  {isZh ? '暂无可引用的节点或资产' : 'No nodes or assets to reference'}
                </div>
              )}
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

        {/* Single Sleek Bottom Control Row */}
        <div className="otv-dock-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
            {/* Model Picker */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setModelTab(getModalityForNode(node.type));
                  setOpenPop(openPop?.kind === 'models' ? null : { kind: 'models' });
                }}
              >
                <Sparkles size={12} aria-hidden="true" />
                <span>{currentModel?.displayName ?? node.data.model ?? (isZh ? '选择模型' : 'Model')}</span>
                {currentModel?.priceLabel && (
                  <span className="otv-badge otv-badge-gold" style={{ height: 17, fontSize: 10 }}>
                    {currentModel.priceLabel}
                  </span>
                )}
                <ChevronDown size={11} aria-hidden="true" />
              </Button>

              {openPop?.kind === 'models' && (
                <div className="otv-popover otv-glass-menu otv-dock-popover" style={{ width: 340, maxWidth: '85vw', padding: 10 }}>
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
                </div>
              )}
            </div>

            {/* Mode Picker */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setOpenPop(openPop?.kind === 'modes' ? null : { kind: 'modes' })}
              >
                <span>{currentModeLabel}</span>
                <ChevronDown size={11} aria-hidden="true" />
              </Button>
              {openPop?.kind === 'modes' && (
                <div className="otv-popover otv-glass-menu otv-dock-popover" style={{ minWidth: 180 }}>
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
                variant="ghost"
                size="sm"
                icon={<SlidersHorizontal size={12} aria-hidden="true" />}
                onClick={() => setOpenPop(openPop?.kind === 'params' ? null : { kind: 'params' })}
              >
                <span>
                  {node.data.aspectRatio ?? '9:16'}
                  {node.type === 'video' || node.type === 'image' ? ` · ${(node.data.resolution ?? '720p').toUpperCase()}` : ''}
                  {node.type === 'video' ? ` · ${node.data.durationSec ?? 5}s` : ''}
                </span>
              </Button>

              {openPop?.kind === 'params' && (
                <div className="otv-popover otv-glass-menu otv-dock-popover" style={{ width: 290, padding: 12 }}>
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
            {/* Compact utility icons: Upload, @ Ref, Style Presets & Advanced */}
            <IconButton
              type="button"
              variant="ghost"
              size="sm"
              title={isZh ? '上传参考素材' : 'Upload Reference'}
              aria-label={isZh ? '上传参考素材' : 'Upload Reference'}
              icon={<Upload size={13} aria-hidden="true" />}
              onClick={() => uploadRef.current?.click()}
            />

            <IconButton
              type="button"
              variant="ghost"
              size="sm"
              className={cn(openPop?.kind === 'at-ref' && 'otv-tool-active')}
              title={isZh ? '@引用节点或资产' : '@ Reference Node or Asset'}
              aria-label={isZh ? '@引用节点或资产' : '@ Reference'}
              icon={<AtSign size={13} aria-hidden="true" />}
              onClick={() => setOpenPop(openPop?.kind === 'at-ref' ? null : { kind: 'at-ref' })}
            />

            <div className="otv-popover-anchor">
              <IconButton
                type="button"
                variant="ghost"
                size="sm"
                className={cn((openPop?.kind === 'presets' || activePresetBadges.length > 0) && 'otv-tool-active')}
                title={isZh ? '风格预设、模板与高级选项' : 'Presets, Templates & Advanced'}
                aria-label={isZh ? '风格预设与高级选项' : 'Presets & Advanced'}
                icon={<Palette size={13} aria-hidden="true" />}
                onClick={() => setOpenPop(openPop?.kind === 'presets' ? null : { kind: 'presets' })}
              />

              {openPop?.kind === 'presets' && (
                <div className="otv-popover otv-glass-menu otv-dock-popover otv-dock-popover-right" style={{ width: 320, maxWidth: '85vw', padding: 10 }}>
                  <div className="otv-chip-rail" style={{ marginBottom: 8 }}>
                    {MATERIAL_CATEGORY_TABS.map((tab) => (
                      <Button
                        key={tab.id}
                        type="button"
                        variant="plain"
                        className={cn('otv-chip', presetTab === tab.id && 'active')}
                        style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                        onClick={() => setPresetTab(tab.id)}
                      >
                        {isZh ? tab.label : tab.labelEn}
                      </Button>
                    ))}
                    <Button
                      type="button"
                      variant="plain"
                      className={cn('otv-chip', presetTab === 'prompts' && 'active')}
                      style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                      onClick={() => setPresetTab('prompts')}
                    >
                      {isZh ? '模板' : 'Prompts'}
                    </Button>
                    <Button
                      type="button"
                      variant="plain"
                      className={cn('otv-chip', presetTab === 'advanced' && 'active')}
                      style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                      onClick={() => setPresetTab('advanced')}
                    >
                      {isZh ? '高级' : 'Advanced'}
                    </Button>
                  </div>

                  {presetTab === 'prompts' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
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
                            <span className="otv-subtle" style={{ fontSize: 11 }}>{tpl.prompt.slice(0, 56)}...</span>
                          </div>
                        </Button>
                      ))}
                    </div>
                  ) : presetTab === 'advanced' ? (
                    <div className="otv-form-stack" style={{ gap: 8, padding: '4px 2px' }}>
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
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                      {allPresets
                        .filter((p) => p.category === presetTab)
                        .map((preset) => {
                          const isSelected =
                            node.data.presets?.styleId === preset.id ||
                            node.data.presets?.paletteId === preset.id ||
                            node.data.presets?.compositionId === preset.id ||
                            node.data.presets?.rhythmId === preset.id ||
                            node.data.presets?.cameraId === preset.id ||
                            Boolean(node.data.presets?.characterIds?.includes(preset.id));
                          return (
                            <Button
                              key={preset.id}
                              type="button"
                              variant="plain"
                              className={cn('otv-mention-item', isSelected && 'active')}
                              onClick={() => applyMaterialPreset(preset)}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                                <span style={{ fontWeight: 600 }}>{isZh ? preset.name : preset.nameEn}</span>
                                <span className="otv-subtle" style={{ fontSize: 11 }}>{preset.description}</span>
                              </div>
                              {isSelected && <Check size={13} aria-hidden="true" />}
                            </Button>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            size="md"
            loading={isRunning}
            icon={isRunning ? undefined : <Zap size={13} aria-hidden="true" />}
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
