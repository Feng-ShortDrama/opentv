import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  AtSign,
  Check,
  ChevronDown,
  Link2,
  Lock,
  LogIn,
  MoreHorizontal,
  Palette,
  Plus,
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
import {
  getAllowedAspectRatios,
  getAllowedDurations,
  getAllowedResolutions,
  matchOpenDesignModel,
  reconcileNodeParamsForModel,
} from '@shared/model-capabilities';
import type {
  AspectRatio,
  CanvasNode,
  MaterialCategory,
  MaterialPreset,
  ModelDescriptor,
  ModelModality,
  NodeStylePresets,
} from '@shared/types';
import { api } from '@/api/client';
import { useAgentTextModels, useAppStore } from '@/store/useAppStore';
import { hasConfiguredByokProvider, isPaidMultimodalPlan } from '@/utils/monetization';
import { formatShortModelName } from '@/utils/nodeVisuals';
import { AttributedOutboundLink } from '../common/AttributedOutboundLink';
import { SelectDropdown } from '../common/SelectDropdown';

type DockPopover =
  | null
  | { kind: 'add-ref' }
  | { kind: 'presets'; tab: MaterialCategory | 'quick' }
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
  const providers = useAppStore((s) => s.providers);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
  const openSettings = useAppStore((s) => s.openSettings);
  const userPresets = useAppStore((s) => s.userPresets);
  const projectAssets = useAppStore((s) => s.projectAssets);
  const selectNodeTake = useAppStore((s) => s.selectNodeTake);
  const takes = node.data.takeHistory ?? [];
  const currentTake = node.data.activeTakeIndex ?? takes.length - 1;
  const cost = takes[currentTake]?.costUsd ?? node.data.lastCostUsd;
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
  const atRefAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openPop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenPop(null);
      }
    };
    const onOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (openPop.kind === 'at-ref') {
        if (atRefAnchorRef.current?.contains(target)) return;
        setOpenPop(null);
        return;
      }
      if (!target.closest('.otv-popover-anchor')) {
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

  const { textModels, selectedModelId } = useAgentTextModels('opentv-native', node.data.model);
  const nodeModality = getModalityForNode(node.type);
  const modelId = nodeModality === 'text' ? selectedModelId : node.data.model;
  const currentModel = useMemo(
    () => models.find((m) => m.id === modelId),
    [models, modelId],
  );
  const atlasHasApiKey = useMemo(
    () => providers.some((p) => p.kind === 'atlascloud' && p.enabled && p.hasApiKey),
    [providers],
  );
  const odModelsForModality = useMemo(
    () => models.filter((m) => m.providerKind === 'opendesign-account' && m.modality === nodeModality),
    [models, nodeModality],
  );
  const mappedOpenDesignModel = useMemo(() => {
    if (!accountStatus?.signedIn || atlasHasApiKey || !modelId || nodeModality === 'text') return undefined;
    if (modelId.startsWith('opendesign:')) return currentModel;
    return matchOpenDesignModel(modelId, modelId, nodeModality, odModelsForModality);
  }, [accountStatus?.signedIn, atlasHasApiKey, modelId, nodeModality, currentModel, odModelsForModality]);

  const effectiveModel = mappedOpenDesignModel ?? currentModel;
  const allowedAspectRatios = useMemo(
    () => getAllowedAspectRatios(node.type, effectiveModel, node.data.mode),
    [node.type, effectiveModel, node.data.mode],
  );
  const allowedResolutions = useMemo(
    () => getAllowedResolutions(node.type, effectiveModel, node.data.aspectRatio, node.data.mode),
    [node.type, effectiveModel, node.data.aspectRatio, node.data.mode],
  );
  const allowedDurations = useMemo(
    () => getAllowedDurations(effectiveModel),
    [effectiveModel],
  );

  useEffect(() => {
    if (node.type !== 'image' && node.type !== 'video') return;
    const patch = reconcileNodeParamsForModel(node.type, node.data, effectiveModel);
    if (Object.keys(patch).length > 0) {
      updateNode(node.id, patch);
    }
  }, [
    node.id,
    node.type,
    node.data.model,
    node.data.mode,
    node.data.aspectRatio,
    node.data.resolution,
    node.data.durationSec,
    effectiveModel,
    updateNode,
  ]);

  const nodeModelCheck = useMemo(() => {
    if (node.type === 'editor' || node.type === 'stage3d' || !modelId) {
      return { ready: true as const };
    }
    if (modelId.startsWith('local/')) return { ready: true as const };
    if (modelId.startsWith('opendesign:')) {
      if (accountStatus?.signedIn) return { ready: true as const };
      return {
        ready: false as const,
        reason: isZh
          ? `当前模型「${currentModel?.displayName ?? modelId}」需要登录 OpenDesign 账号后才能运行。`
          : `Model "${currentModel?.displayName ?? modelId}" requires signing in to OpenDesign first.`,
      };
    }
    const providerId = node.data.providerId || currentModel?.providerId || 'atlascloud';
    const provider = providers.find((p) => p.id === providerId);
    if (!provider || provider.kind === 'local-video' || provider.kind === 'openai-compatible') {
      return { ready: true as const };
    }
    const missingKey =
      ['atlascloud', 'fal', 'wavespeed'].includes(provider.kind) &&
      (!provider.enabled || !provider.hasApiKey);
    if (!missingKey) return { ready: true as const };
    if (accountStatus?.signedIn) {
      if (nodeModality === 'text' && odModelsForModality.length > 0) {
        return { ready: true as const };
      }
      if (mappedOpenDesignModel) {
        return { ready: true as const };
      }
      const suggested = odModelsForModality[0];
      const modelLabel = currentModel?.displayName ?? modelId;
      return {
        ready: false as const,
        suggestedModel: suggested,
        reason: isZh
          ? `当前模型「${modelLabel}」不在已登录的 OpenDesign 目录中，且尚未配置 ${provider.name} API Key。`
          : `Model "${modelLabel}" is not available in your OpenDesign catalog and ${provider.name} has no API key configured.`,
      };
    }
    return { ready: true as const };
  }, [
    node.type,
    node.data.providerId,
    modelId,
    currentModel,
    providers,
    accountStatus?.signedIn,
    nodeModality,
    odModelsForModality,
    mappedOpenDesignModel,
    isZh,
  ]);

  const shortModelLabel = formatShortModelName(modelId, models) || (isZh ? '选择模型' : 'Model');

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const list = (modelTab === 'text' ? textModels : models).filter((m) => {
      if (m.modality !== modelTab) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.description ?? '').toLowerCase().includes(q)
      );
    });
    if (accountStatus?.signedIn && !atlasHasApiKey) {
      return [...list].sort((a, b) => {
        const aOd = a.providerKind === 'opendesign-account' ? 0 : 1;
        const bOd = b.providerKind === 'opendesign-account' ? 0 : 1;
        return aOd - bOd;
      });
    }
    return list;
  }, [models, textModels, modelTab, modelSearch, accountStatus?.signedIn, atlasHasApiKey]);

  const modeOptions = useMemo(() => {
    if (node.type === 'video') {
      return [
        { id: 'text-to-video', label: isZh ? '文生视频' : 'Text to Video' },
        { id: 'image-to-video', label: isZh ? '首帧生视频' : 'First Frame' },
        { id: 'first-last-frame', label: isZh ? '首尾帧' : 'First & Last' },
        { id: 'reference-to-video', label: isZh ? '全能参考' : 'Reference' },
        { id: 'lipsync', label: isZh ? '唇形同步' : 'Lip-Sync' },
        { id: 'video-extend', label: isZh ? '视频续写' : 'Extend' },
        { id: 'upscale', label: isZh ? '高清放大' : 'Upscale' },
      ];
    }
    if (node.type === 'image') {
      return [
        { id: 'text-to-image', label: isZh ? '文生图' : 'Text to Image' },
        { id: 'image-to-image', label: isZh ? '参考编辑' : 'Image Edit' },
        { id: 'upscale', label: isZh ? '高清放大' : 'Upscale' },
      ];
    }
    if (node.type === 'audio') {
      return [
        { id: 'text-to-speech', label: isZh ? '语音配音' : 'Voiceover' },
        { id: 'text-to-sfx', label: isZh ? '场景音效' : 'SFX' },
        { id: 'text-to-music', label: isZh ? '背景音乐' : 'BGM' },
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
    if (!modelId) return 0;
    return computeEstimatedCostUsd(modelId, { durationSec: node.data.durationSec ?? 5 });
  }, [modelId, node.data.durationSec]);

  const activePresetCount = useMemo(() => {
    const p = node.data.presets;
    if (!p) return 0;
    return [p.styleId, p.paletteId, p.compositionId, p.rhythmId, p.cameraId].filter(Boolean).length +
      (p.characterIds?.length ?? 0);
  }, [node.data.presets]);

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
    updateNode(node.id, node.type === 'audio' ? { prompt: val, dialogueText: val } : { prompt: val });
    const match = val.match(/@([^\s@]{0,20})$/);
    if (match) {
      setAtQuery(match[1]);
      setOpenPop({ kind: 'at-ref' });
    } else if (openPop?.kind === 'at-ref') {
      setOpenPop(null);
    }
  };

  const handleRun = () => {
    setOpenPop(null);
    if (node.type === 'editor') {
      void stitchCanvas({ nodeId: node.id, aspectRatio: node.data.aspectRatio ?? '9:16' });
      return;
    }
    void runNode(node.id);
  };

  const isAudioNode = node.type === 'audio';
  const audioMode =
    node.data.mode === 'text-to-sfx' || node.data.mode === 'text-to-music'
      ? node.data.mode
      : 'text-to-speech';
  const supportsTtsVoice =
    isAudioNode &&
    audioMode === 'text-to-speech' &&
    (!currentModel?.supportedModes?.length ||
      currentModel.supportedModes.includes('text-to-speech'));
  const audioTrackRoleLabel =
    (node.data.audioTrackKind ?? (audioMode === 'text-to-music' ? 'bgm' : audioMode === 'text-to-sfx' ? 'sfx' : 'voiceover')) ===
    'bgm'
      ? isZh
        ? '背景音乐轨'
        : 'BGM Track'
      : (node.data.audioTrackKind ?? (audioMode === 'text-to-sfx' ? 'sfx' : 'voiceover')) === 'sfx'
        ? isZh
          ? '音效轨'
          : 'SFX Track'
        : isZh
          ? '人声对白轨'
          : 'Voiceover Track';

  const otherNodes = (canvas?.nodes ?? []).filter((n) => n.id !== node.id);
  const assets = activeProjectId ? projectAssets[activeProjectId] ?? [] : [];
  const filteredRefNodes = useMemo(
    () =>
      otherNodes.filter(
        (n) => !atQuery || n.data.label.toLowerCase().includes(atQuery.toLowerCase()),
      ),
    [otherNodes, atQuery],
  );
  const filteredRefAssets = useMemo(
    () =>
      assets
        .filter((a) => !atQuery || a.name.toLowerCase().includes(atQuery.toLowerCase()))
        .slice(0, 6),
    [assets, atQuery],
  );

  // Upstream connected media thumbs + attached inputAssets for LibTV-style reference slot bar
  const upstreamThumbs = useMemo(() => {
    const incomingIds = new Set(
      (canvas?.edges ?? []).filter((e) => e.target === node.id).map((e) => e.source),
    );
    const items: Array<{ id: string; label: string; url?: string; kind: string; removableIndex?: number }> = [];
    for (const n of canvas?.nodes ?? []) {
      if (!incomingIds.has(n.id)) continue;
      const out = n.data.outputAssets?.[0];
      if (!out) continue;
      const url = api.getAssetFileUrl(activeProjectId, out);
      items.push({ id: `up-${n.id}`, label: n.data.label, url, kind: out.kind });
    }
    (node.data.inputAssets ?? []).forEach((a, idx) => {
      const url = api.getAssetFileUrl(activeProjectId, a);
      items.push({ id: `in-${a.id}-${idx}`, label: a.name, url, kind: a.kind, removableIndex: idx });
    });
    return items;
  }, [canvas?.edges, canvas?.nodes, node.id, node.data.inputAssets, activeProjectId]);

  const promptLength = (node.data.prompt ?? '').length;

  return (
    <div
      ref={dockRef}
      className="otv-param-dock-wrap"
      style={anchorStyle}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="otv-param-dock otv-param-dock-slim">
        <input
          ref={uploadRef}
          type="file"
          multiple
          accept="image/*,video/*,audio/*"
          style={{ display: 'none' }}
          onChange={(e) => void handleUploadToNode(e.target.files)}
        />

        {/* Row 1 (LibTV-style compact reference slots + unified presets/more triggers) */}
        <div className="otv-dock-top-strip">
          <div className="otv-dock-ref-slots">
            {upstreamThumbs.slice(0, 5).map((refItem, idx) => (
              <div key={refItem.id} className="otv-dock-ref-thumb" title={refItem.label}>
                {refItem.kind === 'image' && refItem.url ? (
                  <img src={refItem.url} alt={refItem.label} />
                ) : (
                  <span className="otv-dock-ref-fallback">{idx + 1}</span>
                )}
                <span className="otv-dock-ref-index">{idx + 1}</span>
                {typeof refItem.removableIndex === 'number' && (
                  <Button
                    type="button"
                    variant="plain"
                    className="otv-dock-ref-remove"
                    aria-label="Remove reference"
                    onClick={() => {
                      const next = (node.data.inputAssets ?? []).filter((_, i) => i !== refItem.removableIndex);
                      updateNode(node.id, { inputAssets: next });
                    }}
                  >
                    <X size={9} aria-hidden="true" />
                  </Button>
                )}
              </div>
            ))}

            {/* + Add reference (Upload or Canvas node) */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-dock-add-ref-btn"
                title={isZh ? '添加参考图或连接画布节点' : 'Upload or link canvas reference'}
                onClick={() => setOpenPop(openPop?.kind === 'add-ref' ? null : { kind: 'add-ref' })}
              >
                <Plus size={13} aria-hidden="true" />
                {upstreamThumbs.length === 0 && (
                  <span>{isZh ? '参考素材' : 'Ref'}</span>
                )}
              </Button>

              {openPop?.kind === 'add-ref' && (
                <div className="otv-popover otv-dock-popover" style={{ minWidth: 220 }}>
                  <Button
                    type="button"
                    variant="plain"
                    className="otv-mention-item"
                    onClick={() => {
                      setOpenPop(null);
                      uploadRef.current?.click();
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--od-space-6)' }}>
                      <Upload size={13} aria-hidden="true" />
                      <span>{isZh ? '上传本地图片 / 音视频' : 'Upload local file'}</span>
                    </span>
                  </Button>
                  {otherNodes.length > 0 && (
                    <>
                      <div className="otv-divider" style={{ margin: 'var(--od-space-4) 0' }} />
                      <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', padding: 'var(--od-space-2) var(--od-space-6)' }}>
                        {isZh ? '连接画布节点' : 'Link Canvas Node'}
                      </div>
                      {otherNodes.slice(0, 8).map((n) => (
                        <Button
                          key={n.id}
                          type="button"
                          variant="plain"
                          className="otv-mention-item"
                          onClick={() => insertReference(`@[${n.data.label}]`, n.id)}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--od-space-6)', minWidth: 0 }}>
                            <Link2 size={12} className="otv-subtle" aria-hidden="true" />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.data.label}</span>
                          </span>
                          <span className="otv-badge">{n.type}</span>
                        </Button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="otv-dock-mini-tools">
            {/* Unified Visual Presets (hidden for audio nodes so visual styles never pollute TTS/audio) */}
            {!isAudioNode && (
              <div className="otv-popover-anchor">
                <Button
                  type="button"
                  variant="plain"
                  className={cn('otv-dock-ghost-pill', activePresetCount > 0 && 'active')}
                  onClick={() =>
                    setOpenPop(openPop?.kind === 'presets' ? null : { kind: 'presets', tab: 'style' })
                  }
                >
                  <Palette size={12} aria-hidden="true" />
                  <span>{isZh ? '风格预设' : 'Presets'}</span>
                  {activePresetCount > 0 && <span className="otv-dock-count-dot">{activePresetCount}</span>}
                </Button>

                {openPop?.kind === 'presets' && (
                  <div className="otv-popover otv-dock-popover otv-dock-popover-right" style={{ width: 320, padding: 'var(--od-space-10)' }}>
                    <div className="otv-chip-rail" style={{ marginBottom: 'var(--od-space-8)' }}>
                      {MATERIAL_CATEGORY_TABS.map((tab) => (
                        <Button
                          key={tab.id}
                          type="button"
                          variant="plain"
                          className={cn('otv-chip', openPop.tab === tab.id && 'active')}
                          style={{ height: 24, fontSize: 'var(--od-text-xs)', padding: '0 var(--od-space-8)' }}
                          onClick={() => setOpenPop({ kind: 'presets', tab: tab.id })}
                        >
                          {isZh ? tab.label : tab.labelEn}
                        </Button>
                      ))}
                      <Button
                        type="button"
                        variant="plain"
                        className={cn('otv-chip', openPop.tab === 'quick' && 'active')}
                        style={{ height: 24, fontSize: 'var(--od-text-xs)', padding: '0 var(--od-space-8)' }}
                        onClick={() => setOpenPop({ kind: 'presets', tab: 'quick' })}
                      >
                        {isZh ? '提示词' : 'Prompts'}
                      </Button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-4)', maxHeight: 200, overflowY: 'auto' }}>
                      {openPop.tab === 'quick'
                        ? QUICK_PROMPT_TEMPLATES.map((tpl) => (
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
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-2)', minWidth: 0 }}>
                                <span style={{ fontWeight: 600 }}>{tpl.label}</span>
                                <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>{tpl.prompt.slice(0, 56)}…</span>
                              </div>
                            </Button>
                          ))
                        : allPresets
                            .filter((p) => p.category === openPop.tab)
                            .map((preset) => (
                              <Button
                                key={preset.id}
                                type="button"
                                variant="plain"
                                className="otv-mention-item"
                                onClick={() => applyMaterialPreset(preset)}
                              >
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-2)', minWidth: 0 }}>
                                  <span style={{ fontWeight: 600 }}>{isZh ? preset.name : preset.nameEn}</span>
                                  <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>{preset.description}</span>
                                </div>
                              </Button>
                            ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div ref={atRefAnchorRef} className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className={cn('otv-dock-ghost-pill', openPop?.kind === 'at-ref' && 'active')}
                onClick={() => {
                  setAtQuery('');
                  setOpenPop(openPop?.kind === 'at-ref' ? null : { kind: 'at-ref' });
                }}
                title={isZh ? '插入 @ 引用' : 'Insert @ reference'}
                data-testid="dock-at-ref-btn"
              >
                <AtSign size={12} aria-hidden="true" />
              </Button>

              {openPop?.kind === 'at-ref' && (
                <div
                  className="otv-popover otv-dock-popover otv-dock-popover-right"
                  style={{ width: 268, padding: 'var(--od-space-8)' }}
                  data-testid="dock-at-ref-popover"
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 'var(--od-space-6)',
                      padding: 'var(--od-space-2) var(--od-space-4)',
                      marginBottom: 'var(--od-space-4)',
                    }}
                  >
                    <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', fontWeight: 600 }}>
                      {isZh ? '画布节点 & 本地资产引用' : 'Canvas Nodes & Assets'}
                    </span>
                    <IconButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={isZh ? '关闭引用浮层' : 'Close reference menu'}
                      icon={<X size={12} aria-hidden="true" />}
                      onClick={() => setOpenPop(null)}
                    />
                  </div>
                  {filteredRefNodes.length === 0 && filteredRefAssets.length === 0 ? (
                    <div
                      className="otv-muted"
                      style={{
                        padding: 'var(--od-space-10) var(--od-space-8)',
                        fontSize: 'var(--od-text-xs)',
                        textAlign: 'center',
                      }}
                    >
                      {isZh ? '暂无可引用的节点或资产' : 'No nodes or assets available to reference'}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-2)', maxHeight: 220, overflowY: 'auto' }}>
                      {filteredRefNodes.map((n) => (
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
                      {filteredRefAssets.map((a) => (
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
              )}
            </div>

            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-dock-ghost-pill"
                onClick={() => setOpenPop(openPop?.kind === 'more' ? null : { kind: 'more' })}
                title={isZh ? '负向词与随机种子' : 'Negative prompt & seed'}
              >
                <MoreHorizontal size={13} aria-hidden="true" />
              </Button>
              {openPop?.kind === 'more' && (
                <div className="otv-popover otv-dock-popover otv-dock-popover-right" style={{ padding: 'var(--od-space-10)', minWidth: 230 }}>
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
                        style={{ width: 116 }}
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
        </div>

        {/* Row 2: Clean Prompt Area */}
        <div style={{ position: 'relative' }}>
          <textarea
            ref={textareaRef}
            className="otv-dock-prompt-input nowheel"
            rows={2}
            value={isAudioNode ? (node.data.prompt ?? node.data.dialogueText ?? '') : (node.data.prompt ?? '')}
            onChange={(e) => handlePromptChange(e.target.value)}
            onMouseDown={() => {
              if (openPop && openPop.kind !== 'at-ref') {
                setOpenPop(null);
              } else if (openPop?.kind === 'at-ref' && !atQuery) {
                setOpenPop(null);
              }
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleRun();
              }
            }}
            placeholder={
              isAudioNode
                ? isZh
                  ? '输入角色对白、旁白台词，或描述场景音效 / 背景音乐（Cmd/Ctrl+Enter 运行）…'
                  : 'Enter dialogue, voiceover script, or SFX/BGM description (Cmd/Ctrl+Enter to run)…'
                : isZh
                  ? '描述你想生成的画面、运镜或对白，输入 @ 引用画布节点（Cmd/Ctrl+Enter 运行）…'
                  : 'Describe frame, motion, or dialogue, type @ to reference nodes (Cmd/Ctrl+Enter to run)…'
            }
          />
          {promptLength > 0 && (
            <span className="otv-dock-char-count">
              {isZh ? `字数 ${promptLength}` : `${promptLength} chars`}
            </span>
          )}
        </div>

        {showNegative && (
          <input
            type="text"
            className="otv-input"
            style={{ height: 28, fontSize: 'var(--od-text-xs)' }}
            value={node.data.negativePrompt ?? ''}
            onChange={(e) => updateNode(node.id, { negativePrompt: e.target.value })}
            placeholder={isZh ? '负向提示词（例如：低画质、畸形手指、水印）…' : 'Negative prompt (e.g. blurry, watermark)…'}
          />
        )}

        {!nodeModelCheck.ready && (
          <div
            data-testid="dock-model-unavailable-banner"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--od-space-6)',
              padding: 'var(--od-space-8) var(--od-space-10)',
              borderRadius: 'var(--od-radius-md)',
              background: 'var(--otv-surface-2)',
              border: '1px solid var(--otv-border)',
              fontSize: 'var(--od-text-xs)',
              lineHeight: 1.45,
            }}
          >
            <div className="otv-muted">{nodeModelCheck.reason}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)', flexWrap: 'wrap' }}>
              {nodeModelCheck.suggestedModel ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const target = nodeModelCheck.suggestedModel!;
                    const reconciled = reconcileNodeParamsForModel(node.type, node.data, target);
                    updateNode(node.id, {
                      model: target.id,
                      providerId: target.providerId,
                      ...reconciled,
                    });
                  }}
                >
                  {isZh
                    ? `切换为 ${nodeModelCheck.suggestedModel.displayName}`
                    : `Switch to ${nodeModelCheck.suggestedModel.displayName}`}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setModelTab(nodeModality);
                    setOpenPop({ kind: 'models' });
                  }}
                >
                  {isZh ? '切换可用模型' : 'Switch Model'}
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openSettings('providers')}
              >
                {isZh ? '配置供应商密钥' : 'Configure API Key'}
              </Button>
            </div>
          </div>
        )}

        {/* Row 3: LibTV-style Single-Line Compact Footer (Model | Mode | Params + Generate CTA) */}
        <div className="otv-dock-footer-bar">
          <div className="otv-dock-footer-controls">
            {/* Model Picker */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-dock-inline-btn"
                onClick={() => {
                  setModelTab(getModalityForNode(node.type));
                  setOpenPop(openPop?.kind === 'models' ? null : { kind: 'models' });
                }}
              >
                <Sparkles size={12} aria-hidden="true" />
                <span className="otv-dock-inline-label">{shortModelLabel}</span>
                <ChevronDown size={11} className="otv-subtle" aria-hidden="true" />
              </Button>

              {openPop?.kind === 'models' && (
                <div className="otv-popover otv-dock-popover" style={{ width: 332, maxWidth: '84vw', padding: 'var(--od-space-10)' }}>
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

                  <div className="otv-search-wrap" style={{ marginBottom: 'var(--od-space-8)' }}>
                    <Search size={13} className="otv-subtle" />
                    <input
                      type="text"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder={isZh ? '搜索 H3 / HappyWan / Seedance…' : 'Search models…'}
                    />
                  </div>

                  {!hasConfiguredByokProvider(providers) && !accountStatus?.signedIn && (
                    <div
                      style={{
                        marginBottom: 'var(--od-space-8)',
                        padding: 'var(--od-space-8) var(--od-space-10)',
                        borderRadius: 'var(--otv-radius-sm)',
                        background: 'var(--otv-grad-banner)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 'var(--od-space-8)',
                      }}
                      data-testid="model-picker-signin-banner"
                    >
                      <span style={{ fontSize: 'var(--od-text-xs)', fontWeight: 500 }}>
                        {isZh
                          ? '免配 Key 一键直连多模态托管模型'
                          : 'Zero-key hosted multimodal models'}
                      </span>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        icon={<LogIn size={11} aria-hidden="true" />}
                        onClick={() => {
                          setOpenPop(null);
                          void loginOpenDesign({ hookId: 'model_manager_signin' });
                        }}
                      >
                        <span>{isZh ? '登录 OpenDesign' : 'Sign in'}</span>
                      </Button>
                    </div>
                  )}

                  {!hasConfiguredByokProvider(providers) &&
                    accountStatus?.signedIn &&
                    modelTab !== 'text' &&
                    !isPaidMultimodalPlan(accountStatus.plan) && (
                      <div
                        style={{
                          marginBottom: 'var(--od-space-8)',
                          padding: 'var(--od-space-8) var(--od-space-10)',
                          borderRadius: 'var(--otv-radius-sm)',
                          background: 'var(--otv-surface-2)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 'var(--od-space-8)',
                        }}
                        data-testid="model-picker-upgrade-banner"
                      >
                        <span
                          className="otv-muted"
                          style={{
                            fontSize: 'var(--od-text-xs)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 'var(--od-space-4)',
                          }}
                        >
                          <Lock size={11} aria-hidden="true" />
                          <span>
                            {isZh
                              ? '托管图/视/音模型需 Go Plus 起解锁'
                              : 'Hosted multimodal models require Go Plus+'}
                          </span>
                        </span>
                        <AttributedOutboundLink
                          targetKind="billing_plan"
                          hookId="model_picker_upgrade"
                          area="model_picker"
                          element="model_picker_upgrade"
                          recommendedPlan="plus"
                          variant="primary"
                          size="sm"
                          icon={<ArrowUpRight size={11} aria-hidden="true" />}
                        >
                          <span>{isZh ? '升级 Plus' : 'Upgrade'}</span>
                        </AttributedOutboundLink>
                      </div>
                    )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                    {filteredModels.map((m: ModelDescriptor) => {
                      const savings = getCostSavingsBadge(m.costTier, m.priceUsd, m.modality);
                      const active = m.id === modelId;
                      return (
                        <Button
                          key={m.id}
                          type="button"
                          variant="plain"
                          className={cn('otv-mention-item', active && 'active')}
                          onClick={() => {
                            const nextPatch: Partial<CanvasNode['data']> = {
                              model: m.id,
                              providerId: m.providerId,
                            };
                            if (node.type === 'audio' && m.supportedModes?.length === 1) {
                              const onlyMode = m.supportedModes[0];
                              nextPatch.mode = onlyMode;
                              if (onlyMode === 'text-to-speech') nextPatch.audioTrackKind = 'voiceover';
                              else if (onlyMode === 'text-to-sfx') nextPatch.audioTrackKind = 'sfx';
                              else if (onlyMode === 'text-to-music') nextPatch.audioTrackKind = 'bgm';
                            }
                            if (node.type === 'image' || node.type === 'video') {
                              Object.assign(
                                nextPatch,
                                reconcileNodeParamsForModel(node.type, { ...node.data, ...nextPatch }, m),
                              );
                            }
                            updateNode(node.id, nextPatch);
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

            <span className="otv-dock-sep" aria-hidden="true" />

            {/* Mode Picker */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-dock-inline-btn"
                onClick={() => setOpenPop(openPop?.kind === 'modes' ? null : { kind: 'modes' })}
              >
                <span>{currentModeLabel}</span>
                <ChevronDown size={11} className="otv-subtle" aria-hidden="true" />
              </Button>
              {openPop?.kind === 'modes' && (
                <div className="otv-popover otv-dock-popover" style={{ minWidth: 168 }}>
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

            <span className="otv-dock-sep" aria-hidden="true" />

            {/* Aspect / Resolution / Duration / Audio Popover */}
            <div className="otv-popover-anchor">
              <Button
                type="button"
                variant="plain"
                className="otv-dock-inline-btn"
                aria-expanded={openPop?.kind === 'params'}
                onClick={() => setOpenPop(openPop?.kind === 'params' ? null : { kind: 'params' })}
                data-testid="dock-params-btn"
              >
                <SlidersHorizontal size={12} aria-hidden="true" />
                <span>
                  {isAudioNode
                    ? supportsTtsVoice
                      ? `${node.data.voiceId ?? node.data.speakerVoice ?? 'Zephyr'} · ${audioTrackRoleLabel}`
                      : `${audioTrackRoleLabel}${node.data.durationSec ? ` · ${node.data.durationSec}s` : ''}`
                    : `${node.data.aspectRatio ?? '9:16'}${node.type === 'video' || node.type === 'image' ? ` · ${(node.data.resolution ?? allowedResolutions[0] ?? (node.type === 'image' ? '1K' : '720p')).toUpperCase()}` : ''}${node.type === 'video' ? ` · ${node.data.durationSec ?? allowedDurations[0] ?? 5}s` : ''}`}
                </span>
              </Button>

              {openPop?.kind === 'params' && (
                <div className="otv-popover otv-dock-popover otv-dock-popover-right" style={{ width: 280, padding: 'var(--od-space-12)' }}>
                  <div className="otv-form-stack" style={{ gap: 'var(--od-space-10)' }}>
                    {takes.length > 1 && (
                      <div className="otv-form-row">
                        <span>{isZh ? '生成版本' : 'Takes'}</span>
                        <div className="otv-node-takes">
                          {takes.map((take, index) => (
                            <Button
                              key={take.id}
                              type="button"
                              variant="plain"
                              className={cn('otv-chip', currentTake === index && 'active')}
                              aria-pressed={currentTake === index}
                              disabled={isRunning}
                              onClick={() => void selectNodeTake(node.id, index)}
                            >
                              v{index + 1}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}
                    {cost != null && cost > 0 && (
                      <div className="otv-form-row">
                        <span>{isZh ? '当前版本费用' : 'Current take cost'}</span>
                        <span>${cost.toFixed(4)}</span>
                      </div>
                    )}
                    {!isAudioNode && (
                      <div>
                        <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', marginBottom: 'var(--od-space-4)' }}>
                          {isZh ? '画幅比例' : 'Aspect Ratio'}
                        </div>
                        <div style={{ display: 'flex', gap: 'var(--od-space-4)', flexWrap: 'wrap' }}>
                          {allowedAspectRatios.map((ar) => (
                            <Button
                              key={ar}
                              type="button"
                              variant="plain"
                              className={cn('otv-chip', node.data.aspectRatio === ar && 'active')}
                              onClick={() => {
                                const nextAspect = ar as AspectRatio;
                                const reconciled = reconcileNodeParamsForModel(
                                  node.type,
                                  { ...node.data, aspectRatio: nextAspect },
                                  effectiveModel,
                                );
                                updateNode(node.id, { aspectRatio: nextAspect, ...reconciled });
                              }}
                            >
                              {ar === 'auto' ? (isZh ? '自适应' : 'Auto') : ar}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}

                    {(node.type === 'image' || node.type === 'video') && allowedResolutions.length > 0 && (
                      <div>
                        <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', marginBottom: 'var(--od-space-4)' }}>
                          {isZh ? '输出分辨率' : 'Resolution'}
                        </div>
                        <div style={{ display: 'flex', gap: 'var(--od-space-4)', flexWrap: 'wrap' }}>
                          {allowedResolutions.map((res) => (
                            <Button
                              key={res}
                              type="button"
                              variant="plain"
                              className={cn(
                                'otv-chip',
                                (node.data.resolution ?? '').toLowerCase() === res.toLowerCase() && 'active',
                              )}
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
                          <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', marginBottom: 'var(--od-space-4)' }}>
                            {isZh ? '片段时长' : 'Duration'}
                          </div>
                          {allowedDurations.length <= 8 ? (
                            <div style={{ display: 'flex', gap: 'var(--od-space-4)', flexWrap: 'wrap' }}>
                              {allowedDurations.map((sec) => (
                                <Button
                                  key={sec}
                                  type="button"
                                  variant="plain"
                                  className={cn('otv-chip', (node.data.durationSec ?? allowedDurations[0] ?? 5) === sec && 'active')}
                                  onClick={() => updateNode(node.id, { durationSec: sec })}
                                >
                                  {sec}s
                                </Button>
                              ))}
                            </div>
                          ) : (
                            <SelectDropdown
                              size="md"
                              value={String(node.data.durationSec ?? effectiveModel?.capabilities?.defaultDuration ?? allowedDurations[0])}
                              onValueChange={(val) => updateNode(node.id, { durationSec: Number(val) })}
                              ariaLabel={isZh ? '片段时长' : 'Duration'}
                              options={allowedDurations.map((sec) => ({ value: String(sec), label: `${sec}s` }))}
                            />
                          )}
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
                        {supportsTtsVoice ? (
                          <div>
                            <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', marginBottom: 'var(--od-space-4)' }}>
                              {isZh ? '配音音色' : 'Speaker Voice'}
                            </div>
                            <div style={{ display: 'flex', gap: 'var(--od-space-4)', flexWrap: 'wrap' }}>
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
                        ) : (
                          <div>
                            <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', marginBottom: 'var(--od-space-4)' }}>
                              {isZh ? '音频时长' : 'Audio Duration'}
                            </div>
                            <div style={{ display: 'flex', gap: 'var(--od-space-4)', flexWrap: 'wrap' }}>
                              {[3, 5, 10, 15].map((sec) => (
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
                        )}

                        <div>
                          <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', marginBottom: 'var(--od-space-2)' }}>
                            {isZh ? '剪辑音轨用途' : 'Timeline Track Role'}
                          </div>
                          <div className="otv-muted" style={{ fontSize: 'var(--od-text-xs)', marginBottom: 'var(--od-space-6)' }}>
                            {isZh
                              ? '仅用于成片剪辑混音归类，切换生成能力请使用上方模式菜单'
                              : 'Controls stitch track mixing only; use Mode above to switch TTS/SFX/BGM'}
                          </div>
                          <div style={{ display: 'flex', gap: 'var(--od-space-4)', flexWrap: 'wrap' }}>
                            {(
                              [
                                { id: 'voiceover', label: isZh ? '人声对白轨' : 'Voiceover' },
                                { id: 'bgm', label: isZh ? '背景音乐轨' : 'BGM' },
                                { id: 'sfx', label: isZh ? '场景音效轨' : 'SFX' },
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
            size="md"
            className="otv-dock-run-btn"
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
