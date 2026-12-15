import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  CheckCircle2,
  Cpu,
  Film,
  Grid3x3,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type {
  AssetItem,
  AssetRef,
  ScultaBuildResult,
  ScultaPreset,
  ScultaStatus,
} from '@shared/types';
import { api } from '@/api/client';
import {
  GlbViewport,
  type GlbCameraPreset,
  type GlbLightingPreset,
} from '@/components/canvas/GlbViewport';
import { useAppStore } from '@/store/useAppStore';

export interface ScultaStudioModalProps {
  initialAssetPath?: string;
}

type StudioViewOption = 'quad' | 'iso' | 'front' | 'back' | 'left' | 'right' | 'top';

function toAssetRef(item: AssetItem): AssetRef {
  return {
    id: item.id,
    relativePath: item.relativePath,
    url: item.url,
    kind: item.kind,
    category: item.category,
    role: item.role,
    mimeType: item.mimeType,
    name: item.name,
    width: item.width,
    height: item.height,
    durationSec: item.durationSec,
    sizeBytes: item.sizeBytes,
    createdAt: item.createdAt,
  };
}

export const ScultaStudioModal: React.FC<ScultaStudioModalProps> = ({
  initialAssetPath,
}) => {
  const locale = useAppStore((s) => s.locale);
  const project = useAppStore((s) => s.getActiveProject());
  const activeCanvasId = useAppStore((s) => s.activeCanvasId);
  const projectAssets = useAppStore((s) => s.projectAssets);
  const refreshProjectAssets = useAppStore((s) => s.refreshProjectAssets);
  const addNode = useAppStore((s) => s.addNode);
  const closeModal = useAppStore((s) => s.closeModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const isZh = locale === 'zh-CN';

  const [status, setStatus] = useState<ScultaStatus | null>(null);
  const [presets, setPresets] = useState<ScultaPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');

  const [modelName, setModelName] = useState('cyber-street-lamp');
  const [code, setCode] = useState('');
  const [unit, setUnit] = useState<'m' | 'mm'>('m');
  const [renderView, setRenderView] = useState<StudioViewOption>('quad');
  const [drawBlueprint, setDrawBlueprint] = useState(false);

  const [building, setBuilding] = useState(false);
  const [capturing, setCapturing] = useState<null | 'image' | 'video' | 'sheet'>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ScultaBuildResult | null>(null);

  const [activeGlbPath, setActiveGlbPath] = useState<string | null>(
    initialAssetPath ?? null,
  );
  const [lightingPreset, setLightingPreset] = useState<GlbLightingPreset>('studio');
  const [showGrid, setShowGrid] = useState(true);
  const [activeCameraLabel, setActiveCameraLabel] = useState<GlbCameraPreset>('iso');
  const [meshStats, setMeshStats] = useState<{ meshes: number; triangles: number }>({
    meshes: 0,
    triangles: 0,
  });

  const captureRef = useRef<(() => Promise<Blob | null>) | null>(null);
  const cameraPresetRef = useRef<((preset: GlbCameraPreset) => void) | null>(null);

  const glbAssets = useMemo(() => {
    if (!project) return [];
    const list = projectAssets[project.id] ?? [];
    return list.filter(
      (a) =>
        a.kind === 'model3d' ||
        a.relativePath.toLowerCase().endsWith('.glb'),
    );
  }, [project, projectAssets]);

  // Escape key closes modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeModal]);

  // Fetch Sculta status + presets + project assets on open
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const [st, presetList] = await Promise.all([
          api.getScultaStatus().catch(() => null),
          api.listScultaPresets().catch(() => []),
        ]);
        if (cancelled) return;
        if (st) setStatus(st);
        if (presetList.length > 0) {
          setPresets(presetList);
          const first = presetList[0];
          setSelectedPresetId(first.id);
          setModelName(first.id);
          setUnit(first.unit ?? 'm');
          setCode(first.code);
        }
      } catch {
        // Ignore initial load errors; status badge will reflect state
      }
    })();

    if (project) {
      void refreshProjectAssets(project.id);
    }

    return () => {
      cancelled = true;
    };
  }, [project, refreshProjectAssets]);

  // Auto-select initialAssetPath or latest existing GLB if none selected yet
  useEffect(() => {
    if (initialAssetPath) {
      setActiveGlbPath(initialAssetPath);
      return;
    }
    if (!activeGlbPath && glbAssets.length > 0) {
      setActiveGlbPath(glbAssets[0].relativePath);
    }
  }, [initialAssetPath, glbAssets, activeGlbPath]);

  const activeGlbUrl = useMemo(() => {
    if (!project || !activeGlbPath) return null;
    const matched = glbAssets.find((a) => a.relativePath === activeGlbPath);
    if (matched?.url) return matched.url;
    return api.getAssetFileUrl(project.id, activeGlbPath);
  }, [project, activeGlbPath, glbAssets]);

  const handleSelectPreset = (preset: ScultaPreset) => {
    setSelectedPresetId(preset.id);
    setModelName(preset.id);
    setUnit(preset.unit ?? 'm');
    setCode(preset.code);
    setBuildError(null);
  };

  const handleBuild = async () => {
    if (!project) {
      pushToast(
        isZh ? '请先打开一个项目' : 'Open a project first',
        'warning',
      );
      return;
    }
    if (!code.trim()) {
      setBuildError(isZh ? '请输入 Sculta-Pipe 建模代码' : 'Enter Sculta-Pipe code');
      return;
    }

    setBuilding(true);
    setBuildError(null);
    try {
      const result = await api.buildSculta3d(project.id, {
        name: modelName.trim() || 'sculta-scene',
        code,
        unit,
        views: renderView,
        strict: true,
        drawBlueprint,
        canvasId: activeCanvasId ?? undefined,
      });
      setLastResult(result);
      setActiveGlbPath(result.glbAsset.relativePath);
      await refreshProjectAssets(project.id);
      pushToast(
        isZh
          ? `3D 模型已生成（${result.durationMs}ms）`
          : `3D model built in ${result.durationMs}ms`,
        'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBuildError(msg);
      pushToast(msg, 'error');
    } finally {
      setBuilding(false);
    }
  };

  const triggerCameraPreset = (preset: GlbCameraPreset) => {
    setActiveCameraLabel(preset);
    cameraPresetRef.current?.(preset);
  };

  const captureCurrentAngleAsset = async (): Promise<AssetItem | null> => {
    if (!project) {
      pushToast(isZh ? '请先打开一个项目' : 'Open a project first', 'warning');
      return null;
    }
    if (!activeGlbUrl || !captureRef.current) {
      pushToast(
        isZh ? '请先生成或选择一个 3D 模型' : 'Build or select a 3D model first',
        'warning',
      );
      return null;
    }

    const blob = await captureRef.current();
    if (!blob) {
      throw new Error(
        isZh ? '无法截取 3D 画布，请检查 WebGL 状态' : 'Failed to capture 3D viewport',
      );
    }

    const stem = (modelName.trim() || '3d-shot').replace(/[^a-zA-Z0-9_-]/g, '-');
    const filename = `${stem}-${activeCameraLabel}-${lightingPreset}.png`;
    const file = new File([blob], filename, { type: 'image/png' });
    const uploaded = await api.uploadAsset(project.id, file, {
      category: 'scene',
      role: 'reference',
    });
    await refreshProjectAssets(project.id);
    return uploaded;
  };

  const handleCaptureToImageNode = async () => {
    setCapturing('image');
    try {
      const asset = await captureCurrentAngleAsset();
      if (!asset) return;

      const labelBase = modelName.trim() || '3D 机位';
      addNode('image', {
        data: {
          label: isZh
            ? `3D 机位 · ${labelBase} (${activeCameraLabel})`
            : `3D Angle · ${labelBase} (${activeCameraLabel})`,
          status: 'completed',
          mode: 'image-to-image',
          outputAssets: [toAssetRef(asset)],
          prompt: isZh
            ? `保持 3D 白模机位与空间透视（${labelBase}, ${activeCameraLabel} 视角），精绘为电影级质感关键帧`
            : `Keep exact 3D camera perspective (${labelBase}, ${activeCameraLabel} view), render as cinematic stylized keyframe`,
        },
      });
      pushToast(
        isZh
          ? '已截取当前机位并创建图片节点（可继续旋转截取多机位）'
          : 'Captured camera angle to ImageNode (orbit to capture more angles)',
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setCapturing(null);
    }
  };

  const handleCaptureAndWireVideo = async () => {
    setCapturing('video');
    try {
      const asset = await captureCurrentAngleAsset();
      if (!asset) return;

      const labelBase = modelName.trim() || '3D 场景';
      const imgNode = addNode('image', {
        data: {
          label: isZh
            ? `3D 首帧 · ${labelBase} (${activeCameraLabel})`
            : `3D Keyframe · ${labelBase} (${activeCameraLabel})`,
          status: 'completed',
          mode: 'image-to-image',
          outputAssets: [toAssetRef(asset)],
          prompt: isZh
            ? `基于 3D 白模构图（${labelBase}, ${activeCameraLabel}），保留建筑结构与透视，电影光影渲染`
            : `Stylize 3D blocking (${labelBase}, ${activeCameraLabel}), preserve exact spatial geometry and lighting`,
        },
      });

      if (imgNode) {
        addNode('video', {
          connectFromId: imgNode.id,
          position: {
            x: imgNode.position.x + 360,
            y: imgNode.position.y,
          },
          data: {
            label: isZh
              ? `3D 运镜视频 · ${labelBase}`
              : `3D Shot Video · ${labelBase}`,
            mode: 'image-to-video',
            durationSec: 5,
            prompt: isZh
              ? `从当前 3D 机位缓慢推进镜头，保持空间透视与结构稳定，电影感微动态与光影流动`
              : `Slow cinematic dolly push-in from this exact 3D framing, locked spatial geometry, atmospheric light`,
          },
        });
      }

      pushToast(
        isZh
          ? '已创建「3D 机位图片 → 视频节点」连线（可直接运行 HappyWan / Magi2 / H3）'
          : 'Created wired ImageNode -> VideoNode ready for HappyWan / Magi2 / H3',
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setCapturing(null);
    }
  };

  const handleAddStudioSheet = async () => {
    if (!project) {
      pushToast(isZh ? '请先打开一个项目' : 'Open a project first', 'warning');
      return;
    }

    setCapturing('sheet');
    try {
      let sheetAsset = lastResult?.previewAsset;

      // If viewing an existing GLB without a freshly built previewAsset, render quad view via Sculta
      if (!sheetAsset && activeGlbPath) {
        const rendered = await api.renderScultaViews(project.id, {
          glbRelativePath: activeGlbPath,
          views: 'quad',
          canvasId: activeCanvasId ?? undefined,
        });
        sheetAsset = rendered.previewAsset;
        await refreshProjectAssets(project.id);
      }

      if (!sheetAsset) {
        pushToast(
          isZh ? '请先生成 3D 模型后再加入 4 视角图' : 'Build a 3D model first',
          'warning',
        );
        return;
      }

      const labelBase = modelName.trim() || '3D 白模';
      addNode('image', {
        data: {
          label: isZh
            ? `3D 多视角参考 · ${labelBase}`
            : `3D Multi-View Sheet · ${labelBase}`,
          status: 'completed',
          mode: 'image-to-image',
          outputAssets: [toAssetRef(sheetAsset)],
          prompt: isZh
            ? `3D 空间一致性参考图（${labelBase}），可连线到多图生视频 (Ref2VA) 锁定场景结构`
            : `3D spatial consistency sheet (${labelBase}) for multi-reference Ref2VA video generation`,
        },
      });
      pushToast(
        isZh ? '4 视角白模图已加入画布' : 'Studio multi-view sheet added to canvas',
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setCapturing(null);
    }
  };

  const cameraButtons: Array<{ id: GlbCameraPreset; zh: string; en: string }> = [
    { id: 'front', zh: '正面', en: 'Front' },
    { id: 'iso', zh: '等轴', en: 'Iso' },
    { id: 'low', zh: '低机位', en: 'Low' },
    { id: 'left', zh: '左侧', en: 'Left' },
    { id: 'right', zh: '右侧', en: 'Right' },
    { id: 'top', zh: '俯拍', en: 'Top' },
  ];

  const lightingButtons: Array<{ id: GlbLightingPreset; zh: string; en: string }> = [
    { id: 'studio', zh: '棚拍 Studio', en: 'Studio' },
    { id: 'cyber', zh: '赛博 Cyber', en: 'Cyber' },
    { id: 'golden', zh: '落日 Golden', en: 'Golden' },
  ];

  return (
    <div
      className="otv-modal-backdrop"
      onClick={closeModal}
      data-testid="sculta-studio-modal"
    >
      <div
        className="otv-modal"
        style={{
          maxWidth: 1120,
          width: '96vw',
          height: '86vh',
          maxHeight: 820,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="otv-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="otv-brand-icon" style={{ width: 26, height: 26 }}>
              <Box size={15} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h2 className="otv-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>
                  {isZh ? 'Sculta 3D 场景白模工作室' : 'Sculta 3D Blocking Studio'}
                </span>
                {status && (
                  <span
                    className={`otv-badge ${
                      status.mode === 'native'
                        ? 'otv-badge-success'
                        : status.mode === 'npx'
                          ? 'otv-badge-cyan'
                          : 'otv-badge-warning'
                    }`}
                    title={status.hint}
                  >
                    <Cpu size={11} />
                    <span>
                      {status.mode === 'native'
                        ? `Native ${status.version ?? 'sculta'}`
                        : status.mode === 'npx'
                          ? `npx sculta-3d (WASM)`
                          : isZh
                            ? '未检测到 Sculta'
                            : 'Sculta missing'}
                    </span>
                  </span>
                )}
              </h2>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {glbAssets.length > 0 && (
              <select
                className="otv-select"
                style={{ maxWidth: 230 }}
                value={activeGlbPath ?? ''}
                onChange={(e) => {
                  const next = e.target.value || null;
                  setActiveGlbPath(next);
                  if (next) {
                    const matched = glbAssets.find((a) => a.relativePath === next);
                    if (matched) {
                      setModelName(matched.name.replace(/\.glb$/i, ''));
                    }
                  }
                }}
                title={isZh ? '切换项目内已有 3D GLB 模型' : 'Open existing project GLB'}
              >
                <option value="">
                  {isZh ? `已有 GLB 模型 (${glbAssets.length})` : `Project GLBs (${glbAssets.length})`}
                </option>
                {glbAssets.map((asset) => (
                  <option key={asset.id} value={asset.relativePath}>
                    {asset.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="otv-icon-btn"
              onClick={closeModal}
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 2-Column Studio Body */}
        <div
          className="otv-modal-body"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(350px, 430px) minmax(0, 1fr)',
            gap: 16,
            overflow: 'hidden',
            padding: 16,
          }}
        >
          {/* Left Column: Presets + Sculta-Pipe Editor + Build Controls */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              minHeight: 0,
              overflowY: 'auto',
              paddingRight: 2,
            }}
          >
            {/* Preset Chips */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 11.5,
                  color: 'var(--otv-text-2)',
                  fontWeight: 600,
                }}
              >
                <span>{isZh ? '短剧 / 漫剧一键 3D 预设' : '1-Click 3D Scene Presets'}</span>
                <span className="otv-subtle" style={{ fontWeight: 400 }}>
                  Sculta-Pipe
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {presets.map((preset) => {
                  const active = selectedPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`otv-pill ${active ? 'active' : ''}`}
                      style={{ height: 28, padding: '0 10px', fontSize: 11.5 }}
                      onClick={() => handleSelectPreset(preset)}
                      title={preset.description}
                    >
                      <Sparkles size={11} />
                      <span>{isZh ? preset.name : preset.nameEn}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Name, Unit, Render View */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 68px 104px',
                gap: 8,
              }}
            >
              <input
                type="text"
                className="otv-input"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder={isZh ? '模型名称 (如 cyber-street)' : 'Model name'}
              />
              <select
                className="otv-select"
                value={unit}
                onChange={(e) => setUnit(e.target.value as 'm' | 'mm')}
                title={isZh ? '建模单位' : 'Model unit'}
              >
                <option value="m">m</option>
                <option value="mm">mm</option>
              </select>
              <select
                className="otv-select"
                value={renderView}
                onChange={(e) => setRenderView(e.target.value as StudioViewOption)}
                title={isZh ? '零 GPU 棚拍预览图视角' : 'Studio render view'}
              >
                <option value="quad">{isZh ? '4 视角 Quad' : 'Quad (4-view)'}</option>
                <option value="iso">{isZh ? '等轴 Iso' : 'Iso'}</option>
                <option value="front">{isZh ? '正面 Front' : 'Front'}</option>
                <option value="back">{isZh ? '背面 Back' : 'Back'}</option>
                <option value="left">{isZh ? '左侧 Left' : 'Left'}</option>
                <option value="right">{isZh ? '右侧 Right' : 'Right'}</option>
                <option value="top">{isZh ? '俯视 Top' : 'Top'}</option>
              </select>
            </div>

            {/* Code Editor */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                flex: '1 1 200px',
                minHeight: 190,
                gap: 6,
              }}
            >
              <textarea
                className="otv-textarea"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                spellCheck={false}
                placeholder={`# Sculta-Pipe (Z-up, default m)\nbase = box(1.2, 0.8, 0.2, at=(0,0,0.1)) | mat("primary", color=(0.3,0.34,0.4))`}
                style={{
                  flex: '1 1 auto',
                  minHeight: 180,
                  resize: 'none',
                  fontFamily: 'var(--otv-font-mono)',
                  fontSize: 11.5,
                  lineHeight: 1.5,
                  whiteSpace: 'pre',
                  overflowWrap: 'normal',
                  overflowX: 'auto',
                }}
              />

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    color: 'var(--otv-text-2)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={drawBlueprint}
                    onChange={(e) => setDrawBlueprint(e.target.checked)}
                  />
                  <span>{isZh ? '同时导出三视图蓝图 SVG' : 'Export 3-view SVG blueprint'}</span>
                </label>

                <button
                  type="button"
                  className="otv-btn otv-btn-primary"
                  disabled={building || !project || status?.mode === 'missing'}
                  onClick={() => void handleBuild()}
                  data-testid="sculta-build-btn"
                >
                  {building ? (
                    <Loader2 size={14} className="otv-spin" />
                  ) : (
                    <Play size={13} />
                  )}
                  <span>
                    {building
                      ? isZh
                        ? '正在生成 3D...'
                        : 'Building 3D...'
                      : isZh
                        ? '生成 3D 并预览'
                        : 'Build 3D'}
                  </span>
                </button>
              </div>
            </div>

            {/* Build Error */}
            {buildError && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--otv-radius-sm)',
                  background: 'var(--otv-danger-soft)',
                  color: 'var(--otv-danger)',
                  fontSize: 11.5,
                  lineHeight: 1.45,
                  wordBreak: 'break-word',
                }}
              >
                {buildError}
              </div>
            )}

            {/* Build Result & Studio Preview Thumbnail */}
            {lastResult && (
              <div
                className="otv-card"
                style={{
                  background: 'var(--otv-surface-2)',
                  border: '1px solid var(--otv-border-subtle)',
                  padding: 10,
                  gap: 8,
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <span className="otv-badge otv-badge-success">
                    <CheckCircle2 size={11} />
                    <span>{lastResult.durationMs}ms</span>
                  </span>
                  {lastResult.lintSummary && (
                    <span
                      className="otv-subtle"
                      style={{
                        fontSize: 11,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={lastResult.lintSummary}
                    >
                      {lastResult.lintSummary}
                    </span>
                  )}
                </div>

                {lastResult.previewAsset && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <img
                      src={lastResult.previewAsset.url}
                      alt={lastResult.previewAsset.name}
                      style={{
                        width: 72,
                        height: 72,
                        objectFit: 'cover',
                        borderRadius: 'var(--otv-radius-xs)',
                        border: '1px solid var(--otv-border)',
                        background: '#0d0e14',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {lastResult.glbAsset.name}
                      </div>
                      <div className="otv-muted" style={{ fontSize: 11 }}>
                        {isZh
                          ? '已保存到项目 assets/3d/ 并渲染棚拍预览图'
                          : 'Saved to assets/3d/ with studio preview PNG'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Live Interactive 3D Viewport + Camera & Lighting Controls + Canvas Actions */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              minHeight: 0,
              minWidth: 0,
            }}
          >
            {/* Camera & Lighting Toolbar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              {/* Camera Presets */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                {cameraButtons.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    className={`otv-pill ${activeCameraLabel === cam.id ? 'active' : ''}`}
                    style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                    onClick={() => triggerCameraPreset(cam.id)}
                    disabled={!activeGlbUrl}
                  >
                    {isZh ? `${cam.zh} ${cam.en}` : cam.en}
                  </button>
                ))}
              </div>

              {/* Lighting + Grid + Stats */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                {lightingButtons.map((lt) => (
                  <button
                    key={lt.id}
                    type="button"
                    className={`otv-pill ${lightingPreset === lt.id ? 'active' : ''}`}
                    style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                    onClick={() => setLightingPreset(lt.id)}
                  >
                    <Sun size={11} />
                    <span>{isZh ? lt.zh : lt.en}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className={`otv-pill ${showGrid ? 'active' : ''}`}
                  style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                  onClick={() => setShowGrid((v) => !v)}
                  title={isZh ? '显示/隐藏地面网格' : 'Toggle ground grid'}
                >
                  <Grid3x3 size={11} />
                  <span>{isZh ? '网格' : 'Grid'}</span>
                </button>
                {meshStats.triangles > 0 && (
                  <span className="otv-badge otv-badge-accent">
                    <Layers size={11} />
                    <span>
                      {meshStats.meshes}m · {meshStats.triangles.toLocaleString()} tris
                    </span>
                  </span>
                )}
              </div>
            </div>

            {/* Interactive Three.js GLB Viewport */}
            <div style={{ flex: '1 1 auto', minHeight: 0, position: 'relative' }}>
              <GlbViewport
                url={activeGlbUrl}
                lightingPreset={lightingPreset}
                showGrid={showGrid}
                onCaptureRef={captureRef}
                cameraPresetRef={cameraPresetRef}
                onLoadStats={setMeshStats}
              />
              {activeGlbUrl && (
                <div
                  style={{
                    position: 'absolute',
                    left: 10,
                    bottom: 10,
                    padding: '4px 8px',
                    borderRadius: 'var(--otv-radius-xs)',
                    background: 'rgba(13, 13, 18, 0.72)',
                    color: 'var(--otv-text-2)',
                    fontSize: 10.5,
                    pointerEvents: 'none',
                  }}
                >
                  {isZh
                    ? '左键自由旋转机位 · 滚轮推拉景别 · 右键平移构图'
                    : 'Left-drag orbit · Scroll zoom · Right-drag pan'}
                </div>
              )}
            </div>

            {/* 3 Crisp 1-Click Canvas Actions */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                paddingTop: 2,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="otv-btn otv-btn-primary"
                  disabled={!activeGlbUrl || capturing !== null}
                  onClick={() => void handleCaptureToImageNode()}
                  data-testid="sculta-capture-image-btn"
                >
                  {capturing === 'image' ? (
                    <Loader2 size={13} className="otv-spin" />
                  ) : (
                    <Camera size={13} />
                  )}
                  <span>
                    {isZh ? '截取当前机位 → 图片节点' : 'Capture Angle → Image'}
                  </span>
                </button>

                <button
                  type="button"
                  className="otv-btn"
                  style={{
                    background: 'var(--otv-cyan-soft)',
                    color: 'var(--otv-cyan)',
                  }}
                  disabled={!activeGlbUrl || capturing !== null}
                  onClick={() => void handleCaptureAndWireVideo()}
                  data-testid="sculta-capture-video-btn"
                >
                  {capturing === 'video' ? (
                    <Loader2 size={13} className="otv-spin" />
                  ) : (
                    <Film size={13} />
                  )}
                  <span>
                    {isZh ? '截机位 + 连线生视频' : 'Capture + Wire Video'}
                  </span>
                </button>

                <button
                  type="button"
                  className="otv-btn"
                  disabled={(!lastResult?.previewAsset && !activeGlbPath) || capturing !== null}
                  onClick={() => void handleAddStudioSheet()}
                  data-testid="sculta-add-sheet-btn"
                >
                  {capturing === 'sheet' ? (
                    <Loader2 size={13} className="otv-spin" />
                  ) : (
                    <ImageIcon size={13} />
                  )}
                  <span>
                    {isZh ? '4 视角图加入画布' : 'Add 4-View Sheet'}
                  </span>
                </button>
              </div>

              <button
                type="button"
                className="otv-btn otv-btn-ghost"
                onClick={closeModal}
              >
                {isZh ? '完成返回画布' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
