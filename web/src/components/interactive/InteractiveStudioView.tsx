import { use, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { Badge } from 'open-design-ui/badge';
import { Divider } from 'open-design-ui/divider';
import {
  Dropdown, DropdownContent, DropdownGroup, DropdownGroupLabel, DropdownItem,
  DropdownSeparator, DropdownSub, DropdownSubTrigger, DropdownTrigger,
} from 'open-design-ui/dropdown';
import RiAddLine from 'open-design-ui/icons/add-line';
import RiArrowDownSLine from 'open-design-ui/icons/arrow-down-s-line';
import RiArrowLeftSLine from 'open-design-ui/icons/arrow-left-s-line';
import RiAspectRatioLine from 'open-design-ui/icons/aspect-ratio-line';
import RiCheckLine from 'open-design-ui/icons/check-line';
import RiClapperboardLine from 'open-design-ui/icons/clapperboard-line';
import RiDownloadLine from 'open-design-ui/icons/download-line';
import RiFileTextLine from 'open-design-ui/icons/file-text-line';
import RiFilmLine from 'open-design-ui/icons/film-line';
import RiHomeLine from 'open-design-ui/icons/home-line';
import RiImageAddLine from 'open-design-ui/icons/image-add-line';
import RiLayoutGridLine from 'open-design-ui/icons/layout-grid-line';
import RiMoreLine from 'open-design-ui/icons/more-line';
import RiPencilLine from 'open-design-ui/icons/pencil-line';
import RiSaveLine from 'open-design-ui/icons/save-line';
import RiSparklingLine from 'open-design-ui/icons/sparkling-line';
import RiUploadLine from 'open-design-ui/icons/upload-line';
import RiVideoAddLine from 'open-design-ui/icons/video-add-line';
import { getStoryNodeProductionStage } from '@shared/interactive-engine';
import { INTERACTIVE_TEMPLATES } from '@shared/interactive-templates';
import { validateInteractiveStory } from '@shared/interactive-validator';
import type {
  InteractiveExportOptions, InteractiveStoryDocument, InteractiveStorySummary, MediaSwapReport,
  PlaySessionState, SimulationResult, StoryNodeGenerateRequest, StoryVariableMap, ValidationReport,
} from '@shared/interactive-types';
import { interactiveApi, InteractiveExportBlockedError } from '@/api/interactive';
import { PortalContainer } from '@/productRoot';
import { buildWorkspacePath } from '@/router/paths';
import { canvasKey, useAppStore } from '@/store/useAppStore';
import { trackUiClick } from '@/tracking/tracert';
import { InteractivePlayer, type InteractivePlayerHandle } from './InteractivePlayer';
import { InteractiveDebuggerPanel } from './InteractiveDebuggerPanel';
import { ScriptImport } from './InteractiveHubView';
import { StoryGraphCanvas } from './StoryGraphCanvas';
import { StoryNodeInspector } from './StoryNodeInspector';
import { StoryVariablesAndDiagnostics } from './StoryVariablesAndDiagnostics';
import './interactive.css';

export interface InteractiveStudioViewProps {
  projectId: string;
  canvasId?: string;
  initialStoryId?: string;
}

type Mode = 'edit' | 'split' | 'play';
type Story = InteractiveStoryDocument;
type Format = InteractiveExportOptions['format'];
const row: CSSProperties = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--od-space-8)' };
const stack: CSSProperties = { display: 'grid', gap: 'var(--od-space-12)', alignContent: 'start' };
const scroll: CSSProperties = { minHeight: 0, minWidth: 0, overflow: 'auto' };

function ExportIssues({ report, zh, onFocus, onRetry, onClose }: {
  report: ValidationReport;
  zh: boolean;
  onFocus: (nodeId?: string) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [allow, setAllow] = useState(false);
  const errors = report.issues.filter(issue => issue.severity === 'error');
  const hasPlaceholderIssue = errors.some(issue => issue.code === 'unconfirmed_placeholder');
  const canAllowPlaceholders = !report.budgetExceeded && hasPlaceholderIssue
    && errors.every(issue => issue.code === 'unconfirmed_placeholder');
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} className="otv-ig-export-dialog" data-testid="interactive-export-blocked" onCancel={onClose}
      style={{ background: 'var(--otv-surface-1)', color: 'var(--otv-text-1)', width: 'min(560px, 90vw)',
        maxHeight: '80dvh', overflow: 'auto', border: '1px solid var(--otv-border)', borderRadius: 'var(--otv-radius-lg)' }}>
      <div style={stack}>
        <h2>{zh ? '导出前请处理以下问题' : 'Resolve these issues before export'}</h2>
        {report.budgetExceeded && <p>{zh ? '分支过多，仅检查了主要路径。' : 'Many branches; only primary paths were checked.'}</p>}
        {report.issues.map(issue => (
          <div key={issue.id}>
            <strong>{issue.message}</strong>
            <p>{issue.fixHint}</p>
            <Button size="sm" variant="outline" onClick={() => onFocus(issue.nodeId)}>{zh ? '定位修复' : 'Locate issue'}</Button>
          </div>
        ))}
        {canAllowPlaceholders && (
          <label><input type="checkbox" data-testid="interactive-allow-placeholders" checked={allow}
            onChange={event => setAllow(event.target.checked)} /> {zh ? '允许带分镜图试玩导出' : 'Allow storyboard frames for a test export'}</label>
        )}
        <div style={row}>
          {canAllowPlaceholders && <Button disabled={!allow} onClick={onRetry}>{zh ? '重新导出' : 'Export again'}</Button>}
          <Button variant="secondary" onClick={onClose}>{zh ? '取消' : 'Cancel'}</Button>
        </div>
      </div>
    </dialog>
  );
}

export function InteractiveStudioView(props: InteractiveStudioViewProps) {
  const [params] = useSearchParams();
  const storyId = params.get('story') || props.initialStoryId;
  return <Studio key={`${props.projectId}:${storyId ?? ''}`} {...props} initialStoryId={storyId} />;
}

function Studio({ projectId, canvasId, initialStoryId }: InteractiveStudioViewProps) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const zh = useAppStore(state => state.locale === 'zh-CN');
  const locale = zh ? 'zh-CN' : 'en-US';
  const activeCanvasId = useAppStore(state => state.activeCanvasId);
  const projectAssets = useAppStore(state => state.projectAssets[projectId]);
  const refreshProjectAssets = useAppStore(state => state.refreshProjectAssets);
  const openCanvas = useAppStore(state => state.openCanvas);
  const selectCanvasNode = useAppStore(state => state.selectNode);
  const requestFocusNode = useAppStore(state => state.requestFocusNode);
  const pushToast = useAppStore(state => state.pushToast);
  const setViewMode = useAppStore(state => state.setViewMode);
  const saves = useAppStore(state => state.canvasSaves);
  const portalContainer = use(PortalContainer);
  const canvas = canvasId || activeCanvasId || undefined;
  const [stories, setStories] = useState<InteractiveStorySummary[]>([]);
  const [story, setStory] = useState<Story | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const manifestFile = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState<'saved' | 'pending' | 'failed'>('saved');
  const queryMode = params.get('mode');
  const [mode, setMode] = useState<Mode>(queryMode === 'play' ? 'play' : queryMode === 'split' ? 'split' : 'edit');
  const [selected, selectNode] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'basic' | 'media'>('basic');
  const [productionOpen, setProductionOpen] = useState(0);
  const [generatingNodeId, setGeneratingNodeId] = useState<string | null>(null);
  const [batchTarget, setBatchTarget] = useState<'image' | 'video'>();
  const [debug, setDebug] = useState<{ start?: string; variables?: StoryVariableMap; key: number }>({ key: 0 });
  const [session, setSession] = useState<PlaySessionState | null>(null);
  const player = useRef<InteractivePlayerHandle>(null);
  const [swap, setSwap] = useState<MediaSwapReport | null>(null);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [blocked, setBlocked] = useState<{ format: Format; report: ValidationReport }>();
  const [showScript, setShowScript] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const latest = useRef<Story | null>(null);
  const mounted = useRef(true);
  const generationAbort = useRef<AbortController | null>(null);
  const validation = useMemo(() => story && validateInteractiveStory(story, { strictMedia: true }), [story]);
  const featured = INTERACTIVE_TEMPLATES.find(item => item.featured) ?? INTERACTIVE_TEMPLATES[0];
  const saveKey = `interactive:${projectId}:${story?.id}`;
  const stages = story?.nodes.map(getStoryNodeProductionStage) ?? [];
  const storyboardCount = stages.filter(stage => stage !== 'draft').length;
  const videoCount = stages.filter(stage => stage === 'video').length;
  const node = story?.nodes.find(item => item.id === selected) ?? null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    async function load() {
      const result = await interactiveApi.listProjectStories(projectId);
      if (cancelled) return;
      setStories(result.stories);
      const id = initialStoryId ?? result.stories[0]?.id;
      if (!id) return;
      const key = `interactive:${projectId}:${id}`;
      await saves.flush(key);
      if (cancelled) return;
      if (saves.hasUnsavedChanges(key)) {
        throw new Error(zh ? '还有未保存的修改，无法重新载入。' : 'Unsaved edits prevent reloading this film.');
      }
      const response = await interactiveApi.getStory(projectId, id);
      if (cancelled) return;
      latest.current = response.story;
      setStory(response.story);
      setSelected(response.story.startNodeId);
    }
    void load().catch(error => {
      if (!cancelled) setLoadError(String(error));
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, initialStoryId, reload, saves]);

  useEffect(() => {
    const targetMode: Mode = queryMode === 'play' ? 'play' : queryMode === 'split' ? 'split' : 'edit';
    setMode(current => (current === targetMode ? current : targetMode));
  }, [queryMode]);

  useEffect(() => {
    void refreshProjectAssets(projectId);
  }, [projectId, refreshProjectAssets]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generationAbort.current?.abort();
      generationAbort.current = null;
      if (latest.current) {
        void saves.flush(`interactive:${projectId}:${latest.current.id}`);
      }
    };
  }, [projectId, saves]);

  function setSelected(id: string | null) {
    selectNode(id);
    if (id !== selected) setInspectorTab('basic');
  }
  function openNodeProduction(nodeId: string) {
    selectNode(nodeId);
    setInspectorTab('media');
    // Reopen production even after manually switching tabs on the same scene.
    setProductionOpen(previous => previous + 1);
    if (mode !== 'edit') switchMode('edit');
  }
  function apply(next: Story) {
    latest.current = next;
    setStory(next);
    setSimulation(null);
    setSwap(null);
  }
  function edit(next: Story) {
    if (busy) return;
    apply(next);
    setSaving('pending');
    const key = `interactive:${projectId}:${next.id}`;
    saves.enqueue(key, async () => {
      try {
        const result = await interactiveApi.saveStory(projectId, next.id, next);
        if (latest.current !== next) return;
        latest.current = result.story;
        setStory(result.story);
        setSaving('saved');
      } catch (error) {
        if (latest.current === next) {
          setSaving('failed');
          pushToast(zh ? '影游未保存，请检查后手动保存。' : 'Film not saved. Check the story and save again.', 'error');
        }
        throw error;
      }
    });
  }
  async function run(operation: () => Promise<void> | void) {
    if (busy) return;
    if (saving === 'failed' && story) edit(story);
    setBusy(true);
    try {
      await saves.flush(saveKey);
      if (saves.hasUnsavedChanges(saveKey)) return;
      await operation();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (!mounted.current) return;
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  function open(id: string) {
    const next = new URLSearchParams(params);
    next.set('story', id);
    next.delete('mode');
    setParams(next);
  }
  function importManifest(file: File) {
    void run(async () => {
      const text = await file.text();
      let manifest: unknown;
      try {
        manifest = JSON.parse(text);
      } catch {
        throw new Error(zh ? '文件格式无法识别，请选择有效的互动作品文件。' : 'Unrecognized file format. Choose a valid interactive story file.');
      }
      const result = await interactiveApi.importInteractiveManifest(projectId, { manifest });
      open(result.story.id);
    });
  }
  function renderVideos(nodeId?: string) {
    return run(async () => {
      if (!story) return;
      setRendering(true);
      try {
        const result = nodeId
          ? await interactiveApi.renderInteractiveVideos(projectId, story.id, { nodeIds: [nodeId] })
          : await interactiveApi.renderInteractiveVideos(projectId, story.id);
        apply(result.story);
        void refreshProjectAssets(projectId);
        const rendered = result.renderedNodeIds.length;
        const skipped = result.skippedNodeIds.length;
        pushToast(zh ? `已生成 ${rendered} 段预览视频，跳过 ${skipped} 个已有片段` : `Videos rendered: ${rendered} · Scenes skipped: ${skipped}`, 'success');
      } finally {
        setRendering(false);
      }
    });
  }
  function generateNodeMedia(req: StoryNodeGenerateRequest) {
    return run(async () => {
      if (!story) return;
      trackUiClick('interactive', 'generate_media', { work_id: projectId, option_value: req.target, trigger: 'inspector' });
      const controller = new AbortController();
      generationAbort.current = controller;
      setGeneratingNodeId(req.nodeId);
      try {
        const result = await interactiveApi.generateNodeMedia(projectId, story.id, req, controller.signal);
        if (!mounted.current || controller.signal.aborted) return;
        apply(result.story);
        setSwap(result.report);
        void refreshProjectAssets(projectId);
        const output = req.target === 'image' ? (zh ? '分镜图' : 'Storyboard frame') : (zh ? '视频' : 'Video');
        const note = result.usedParentLastFrame ? (zh ? ' · 已衔接上一幕' : ' · Continued from previous') : '';
        pushToast(zh ? `${output}已生成${note}` : `${output} generated${note}`, 'success');
      } finally {
        if (generationAbort.current === controller) generationAbort.current = null;
        if (mounted.current) setGeneratingNodeId(null);
      }
    });
  }
  function batchGenerate(target: 'image' | 'video') {
    return run(async () => {
      if (!story) return;
      trackUiClick('interactive', 'generate_media', { work_id: projectId, option_value: target, trigger: 'batch' });
      const controller = new AbortController();
      generationAbort.current = controller;
      setBatchTarget(target);
      try {
        const result = await interactiveApi.batchGenerateMedia(projectId, story.id, {
          target, onlyMissing: true, inheritParentLastFrame: true, useCastReferences: true,
        }, controller.signal);
        if (!mounted.current || controller.signal.aborted) return;
        apply(result.story);
        void refreshProjectAssets(projectId);
        const generated = result.generatedNodeIds.length;
        const skipped = result.skippedNodeIds.length;
        const failed = result.failedNodes.length;
        pushToast(zh ? `已生成 ${generated} · 跳过 ${skipped} · 失败 ${failed}`
          : `Generated ${generated} · Skipped ${skipped} · Failed ${failed}`, failed ? 'warning' : 'success');
      } finally {
        if (generationAbort.current === controller) generationAbort.current = null;
        if (mounted.current) setBatchTarget(undefined);
      }
    });
  }
  function linkNodeToCanvas(nodeId: string, nodeType: 'image' | 'video' = 'video') {
    return run(async () => {
      if (!story) return;
      trackUiClick('interactive', 'canvas_sync', { work_id: projectId, option_value: 'link' });
      if (canvas) {
        const key = canvasKey(projectId, canvas);
        await saves.flush(key);
        if (saves.hasUnsavedChanges(key)) throw new Error(zh ? '请先保存画布修改' : 'Save pending canvas edits first.');
      }
      const result = await interactiveApi.linkNodeToCanvas(projectId, story.id, { nodeId, canvasId: canvas, nodeType });
      if (!mounted.current) return;
      apply(result.story);
      // Switching views alone keeps the old canvas in memory.
      const opened = await openCanvas(projectId, result.canvasId, { preserveViewMode: true });
      if (!opened.ok) return;
      selectCanvasNode(result.canvasNodeId);
      requestFocusNode(result.canvasNodeId);
      setViewMode('canvas');
      void navigate(buildWorkspacePath(projectId, 'canvas', result.canvasId));
    });
  }
  function syncNodeFromCanvas(nodeId: string) {
    return run(async () => {
      if (!story) return;
      trackUiClick('interactive', 'canvas_sync', { work_id: projectId, option_value: 'sync' });
      const result = await interactiveApi.syncNodeFromCanvas(projectId, story.id, { nodeId });
      apply(result.story);
      if (result.report) setSwap(result.report);
      if (result.synced) void refreshProjectAssets(projectId);
      pushToast(result.synced ? (zh ? '已同步画布成品' : 'Synced canvas output')
        : (zh ? '关联画布还没有新的出图或视频' : 'No new output on the linked canvas.'), result.synced ? 'success' : 'info');
    });
  }
  function create(input: Parameters<typeof interactiveApi.createStory>[1] | { mode: 'canvas' }) {
    if (input.mode === 'canvas') {
      trackUiClick('interactive', 'import_canvas', { work_id: projectId, trigger: 'studio' });
    } else {
      trackUiClick('interactive', 'create_story', {
        work_id: projectId,
        option_value: input.mode,
        trigger: 'studio',
      });
    }
    void run(async () => {
      const response = input.mode === 'canvas'
        ? await interactiveApi.importFromCanvas(projectId, { canvasId: canvas })
        : await interactiveApi.createStory(projectId, { ...input, sourceCanvasId: canvas });
      open(response.story.id);
    });
  }
  function syncModeParam(next: Mode) {
    const updated = new URLSearchParams(params);
    if (next === 'edit') updated.delete('mode');
    else updated.set('mode', next);
    setParams(updated, { replace: true });
  }
  function launch(start?: string, variables?: StoryVariableMap) {
    setSession(null);
    setDebug(previous => ({ start, variables, key: previous.key + 1 }));
    setMode('split');
    syncModeParam('split');
  }
  function switchMode(next: Mode) {
    trackUiClick('interactive', 'switch_mode', { work_id: projectId, option_value: next });
    setShowScript(false);
    setShowIssues(false);
    if (next === 'split') launch();
    else {
      setMode(next);
      syncModeParam(next);
    }
  }
  function focusIssue(id?: string) {
    setBlocked(undefined);
    setMode('edit');
    syncModeParam('edit');
    if (id) setSelected(id);
    setShowIssues(!id);
  }
  function exportFilm(format: Format, allowPlaceholders = false) {
    if (!story) return;
    trackUiClick('interactive', 'export_story', { work_id: projectId, option_value: format });
    setBlocked(undefined);
    void run(async () => {
      try {
        const result = await interactiveApi.exportStory(projectId, story.id, { format, allowPlaceholders });
        const url = URL.createObjectURL(result.blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = result.filename;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        if (!(error instanceof InteractiveExportBlockedError)) throw error;
        setBlocked({ format, report: error.validation });
      }
    });
  }
  function duplicate(id: string) {
    const original = story?.nodes.find(item => item.id === id);
    if (!original || !story) return;
    const copy = structuredClone(original);
    copy.id = crypto.randomUUID();
    copy.title += zh ? ' 副本' : ' Copy';
    let index = 1;
    do { copy.code = `${original.code}-${index++}`; } while (story.nodes.some(item => item.code === copy.code));
    do { copy.position.y += 300; } while (story.nodes.some(item =>
      Math.abs(item.position.x - copy.position.x) < 240 && Math.abs(item.position.y - copy.position.y) < 230));
    if (copy.ending) copy.ending.id = crypto.randomUUID();
    for (const choice of copy.choices) {
      const next = crypto.randomUUID();
      if (copy.choiceTrigger?.timeoutChoiceId === choice.id) copy.choiceTrigger.timeoutChoiceId = next;
      const zone = copy.branchInteraction?.zones?.find(item => item.choiceId === choice.id);
      if (zone) zone.choiceId = next;
      choice.id = next;
    }
    for (const event of copy.events) {
      event.id = crypto.randomUUID();
      if (event.branches) {
        for (const branch of event.branches) branch.id = crypto.randomUUID();
      }
    }
    if (copy.subtitles) {
      for (const line of copy.subtitles) line.id = crypto.randomUUID();
    }
    edit({ ...story, nodes: [...story.nodes, copy] });
    setSelected(copy.id);
  }
  function remove(id: string) {
    if (!story || !window.confirm(zh ? '删除这个片段？指向它的分支需要重新连线。' : 'Delete this scene? Incoming branches will need reconnecting.')) return;
    const nodes = story.nodes.filter(item => item.id !== id);
    edit({ ...story, nodes, startNodeId: story.startNodeId === id ? nodes[0]?.id ?? '' : story.startNodeId });
    setSelected(nodes[0]?.id ?? null);
  }

  const back = (view: 'canvas' | 'storyboard') => void run(() => {
    setViewMode(view);
    void navigate(buildWorkspacePath(projectId, view, canvas));
  });
  const script = <ScriptImport zh={zh} busy={busy} onImport={(scriptText, title) => create({ mode: 'script', scriptText, title })} />;
  const importCanvas = (
    <Button disabled={busy} size="sm" variant="secondary" data-testid="studio-import-canvas" icon={<RiFilmLine />}
      onClick={() => create({ mode: 'canvas' })}>{zh ? '从画布导入' : 'Import canvas'}</Button>
  );
  const importJson = (
    <Button size="sm" variant="secondary" disabled={busy} icon={<RiUploadLine />} data-testid="studio-import-manifest"
      title={zh ? '导入作品文件' : 'Import film file'} onClick={() => manifestFile.current?.click()}>
      {zh ? '导入作品' : 'Import file'}
    </Button>
  );
  const blank = <Button size="sm" disabled={busy} variant="outline" icon={<RiAddLine />} data-testid="studio-new-blank"
    onClick={() => create({ mode: 'blank' })}>{zh ? '空白新建' : 'New blank film'}</Button>;
  const modes = { edit: zh ? '编排' : 'Edit', split: zh ? '分屏' : 'Split', play: zh ? '试玩' : 'Play' };
  const saveLabel = zh ? { saved: '已保存', pending: '保存中…', failed: '未保存' }
    : { saved: 'Saved', pending: 'Saving…', failed: 'Unsaved' };
  const issues = validation?.issues.filter(issue => issue.severity === 'error') ?? [];
  const producing = Boolean(batchTarget || rendering);
  const fixTiming = (id: string) => run(async () => {
    if (story) apply((await interactiveApi.fixNodeTiming(projectId, story.id, id)).story);
  });
  const graph = story && <StoryGraphCanvas story={story} locale={locale} validation={validation}
    selectedNodeId={selected} activePlayNodeId={mode === 'split' ? session?.currentNodeId : undefined}
    onProduceNode={openNodeProduction} generatingNodeId={generatingNodeId}
    onChangeStory={edit} onPlayFromNode={launch} onSelectNode={setSelected} />;
  return (
    <section className="otv-ig-studio" data-testid="interactive-studio" data-mode={mode}
      style={{ minWidth: 0, minHeight: 0, height: '100%', flex: 1, display: 'flex', flexDirection: 'column' }}>
      <input type="file" hidden accept=".json,application/json" ref={manifestFile} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) importManifest(file);
      }} />
      <header className="otv-ig-topbar">
        <div className="otv-ig-topbar-left">
          <Button size="sm" variant="ghost" icon={<RiArrowLeftSLine size={16} />} disabled={busy} onClick={() => back('canvas')}>
            {zh ? '画布' : 'Canvas'}
          </Button>
          <Divider orientation="vertical" />
          {renaming && story ? (
            <input autoFocus className="otv-ig-input otv-ig-rename-input" aria-label={zh ? '影游标题' : 'Film title'}
              data-testid="studio-title" value={story.title} disabled={busy}
              onChange={event => edit({ ...story, title: event.target.value })}
              onBlur={() => setRenaming(false)}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === 'Escape') setRenaming(false); }} />
          ) : (
            <Dropdown>
              <DropdownTrigger render={
                <Button size="sm" variant="ghost" className="otv-ig-story-trigger" disabled={busy || loading}
                  data-testid="studio-story-select">
                  <span className="otv-ig-ellipsis">{story?.title ?? (zh ? '互动影游' : 'Interactive film')}</span>
                  <RiArrowDownSLine size={14} aria-hidden="true" />
                </Button>
              } />
              <DropdownContent container={portalContainer} placement="bottom-start" positionerClassName="otv-od-positioner">
                {!!stories.length && <>
                  <DropdownGroup>
                    <DropdownGroupLabel>{zh ? '当前项目作品' : 'Stories in project'}</DropdownGroupLabel>
                    {stories.map(item => (
                      <DropdownItem key={item.id} icon={item.id === story?.id ? <RiCheckLine size={14} /> : undefined}
                        onClick={() => void run(() => open(item.id))}>
                        {item.id === story?.id ? story.title : item.title}
                      </DropdownItem>
                    ))}
                  </DropdownGroup>
                  <DropdownSeparator />
                </>}
                {story && <DropdownItem icon={<RiPencilLine size={14} />} onClick={() => setRenaming(true)}>
                  {zh ? '重命名作品' : 'Rename'}
                </DropdownItem>}
                <DropdownGroup>
                  <DropdownGroupLabel>{zh ? '新建与导入' : 'New & import'}</DropdownGroupLabel>
                  <DropdownItem icon={<RiAddLine size={14} />} data-testid="studio-new-blank" onClick={() => create({ mode: 'blank' })}>
                    {zh ? '新建空白影游' : 'New blank film'}
                  </DropdownItem>
                  <DropdownSub>
                    <DropdownSubTrigger icon={<RiLayoutGridLine size={14} />} data-testid="studio-template">
                      {zh ? '从模板新建' : 'New from template'}
                    </DropdownSubTrigger>
                    <DropdownContent container={portalContainer} placement="right-start" positionerClassName="otv-od-positioner">
                      {INTERACTIVE_TEMPLATES.map(template => (
                        <DropdownItem key={template.id} onClick={() => create({ mode: 'template', templateId: template.id })}>
                          {template.title}
                        </DropdownItem>
                      ))}
                    </DropdownContent>
                  </DropdownSub>
                  <DropdownItem icon={<RiFilmLine size={14} />} data-testid="studio-import-canvas" onClick={() => create({ mode: 'canvas' })}>
                    {zh ? '从画布导入' : 'Import from canvas'}
                  </DropdownItem>
                  <DropdownItem icon={<RiFileTextLine size={14} />} onClick={() => { setMode('edit'); setShowScript(v => !v); }}>
                    {zh ? '导入剧本' : 'Import script'}
                  </DropdownItem>
                  <DropdownItem icon={<RiUploadLine size={14} />} data-testid="studio-import-manifest"
                    onClick={() => manifestFile.current?.click()}>
                    {zh ? '导入作品文件' : 'Import file'}
                  </DropdownItem>
                </DropdownGroup>
              </DropdownContent>
            </Dropdown>
          )}
        </div>

        <div className="otv-ig-topbar-center">
          {story && (
            <div className="otv-ig-segmented" role="group" aria-label={zh ? '工作模式' : 'Studio mode'}>
              {(['edit', 'split', 'play'] as const).map(item => (
                <Button key={item} size="xs" variant="plain" data-testid={`studio-mode-${item}`}
                  aria-pressed={mode === item} disabled={busy} onClick={() => switchMode(item)}>
                  {modes[item]}
                </Button>
              ))}
            </div>
          )}
        </div>

        <div className="otv-ig-topbar-right">
          {story && <>
            {mode !== 'play' && <>
              {saving !== 'saved' && (
                <span role="status" className="otv-ig-save-hint" data-testid="studio-save-status">{saveLabel[saving]}</span>
              )}
              <Button size="sm" variant="ghost" data-testid="studio-validation"
                title={saveLabel[saving]} onClick={() => { setMode('edit'); setShowIssues(!showIssues); }}>
                <Badge dot variant={validation?.valid ? 'success' : 'warning'} />
                {validation?.budgetExceeded ? (zh ? '部分已检' : 'Partial')
                  : issues.length ? (zh ? `待修复 ${issues.length}` : `${issues.length} issues`) : (zh ? '检查通过' : 'Valid')}
              </Button>
              <Dropdown>
                <DropdownTrigger render={
                  <Button size="sm" variant="secondary" icon={<RiSparklingLine size={14} />} disabled={busy || !stages.length}
                    loading={producing} data-testid="studio-batch-produce">
                    {producing ? (zh ? '出片中…' : 'Generating…') : (zh ? '出片' : 'Produce')}
                    <RiArrowDownSLine size={13} aria-hidden="true" />
                  </Button>
                } />
                <DropdownContent container={portalContainer} placement="bottom-end" positionerClassName="otv-od-positioner">
                  <DropdownGroup>
                    <DropdownGroupLabel data-testid="studio-production-progress">
                      {zh ? `分镜 ${storyboardCount}/${stages.length} · 视频 ${videoCount}/${stages.length}`
                        : `Frames ${storyboardCount}/${stages.length} · Videos ${videoCount}/${stages.length}`}
                    </DropdownGroupLabel>
                    <DropdownItem icon={<RiImageAddLine size={14} />} onClick={() => void batchGenerate('image')}>
                      {zh ? '生成未完成分镜图' : 'Generate missing frames'}
                    </DropdownItem>
                    <DropdownItem icon={<RiSparklingLine size={14} />} onClick={() => void batchGenerate('video')}>
                      {zh ? '生成未完成视频' : 'Generate missing videos'}
                    </DropdownItem>
                  </DropdownGroup>
                  <DropdownSeparator />
                  <DropdownItem icon={<RiVideoAddLine size={14} />} data-testid="studio-render-videos"
                    onClick={() => void renderVideos()}>
                    {zh ? '快速合成动态预览' : 'Render quick previews'}
                  </DropdownItem>
                </DropdownContent>
              </Dropdown>
            </>}
            <Dropdown>
              <DropdownTrigger render={
                <Button size="sm" variant="primary" icon={<RiDownloadLine size={14} />} disabled={busy}>
                  {zh ? '导出' : 'Export'}
                  <RiArrowDownSLine size={13} aria-hidden="true" />
                </Button>
              } />
              <DropdownContent container={portalContainer} placement="bottom-end" positionerClassName="otv-od-positioner">
                <DropdownItem icon={<RiDownloadLine size={14} />} data-testid="studio-export-html"
                  onClick={() => exportFilm('html')}>
                  {zh ? '导出网页 (.html)' : 'Export webpage (.html)'}
                </DropdownItem>
                <DropdownItem icon={<RiDownloadLine size={14} />} data-testid="studio-export-zip"
                  onClick={() => exportFilm('zip')}>
                  {zh ? '导出离线包 (.zip)' : 'Export offline ZIP'}
                </DropdownItem>
              </DropdownContent>
            </Dropdown>
            <Dropdown>
              <DropdownTrigger render={
                <IconButton size="sm" variant="ghost" disabled={busy} icon={<RiMoreLine size={16} />}
                  aria-label={zh ? '更多操作' : 'More actions'} />
              } />
              <DropdownContent container={portalContainer} placement="bottom-end" positionerClassName="otv-od-positioner">
                <DropdownItem icon={<RiAspectRatioLine size={14} />} data-testid="studio-aspect"
                  shortcut={story.aspectRatio}
                  onClick={() => edit({ ...story, aspectRatio: story.aspectRatio === '16:9' ? '9:16' : '16:9' })}>
                  {zh ? '切换画幅' : 'Aspect ratio'}
                </DropdownItem>
                <DropdownItem icon={<RiSaveLine size={14} />} data-testid="studio-save"
                  onClick={() => void run(() => pushToast(zh ? '已保存' : 'Saved', 'success'))}>
                  {zh ? '立即保存' : 'Save now'}
                </DropdownItem>
                <DropdownSeparator />
                <DropdownItem icon={<RiClapperboardLine size={14} />} onClick={() => back('storyboard')}>
                  {zh ? '切换到故事板' : 'Storyboard'}
                </DropdownItem>
                <DropdownItem icon={<RiHomeLine size={14} />} onClick={() => void run(() => void navigate('/interactive'))}>
                  {zh ? '互动影游大厅' : 'Interactive hub'}
                </DropdownItem>
              </DropdownContent>
            </Dropdown>
          </>}
        </div>
      </header>
      {loading ? <p>{zh ? '正在载入剧情…' : 'Loading story…'}</p> : loadError ? (
        <div role="alert">{loadError} <Button onClick={() => setReload(reload + 1)}>{zh ? '重试' : 'Retry'}</Button></div>
      ) : !story ? (
        <div className="otv-ig-empty" data-testid="studio-empty"
          style={{ ...stack, ...scroll, maxWidth: 660, margin: 'auto', padding: 'var(--od-space-24)' }}>
          <h2>{zh ? '开始创作互动影游' : 'Start your interactive film'}</h2>
          {importCanvas}
          {importJson}
          <Button data-testid="studio-create-featured" disabled={busy} onClick={() => create({ mode: 'template', templateId: featured.id })}>
            {zh ? '体验样片《午夜末班车》' : 'Try The Midnight Train'}
          </Button>
          {blank}
          <Divider />
          {script}
        </div>
      ) : <>
        {showScript && mode === 'edit' && script}
        {showIssues && mode === 'edit' && <div data-testid="studio-issues" role="region" style={{ ...scroll, maxHeight: '22dvh' }}>
          {validation?.budgetExceeded && <p>{zh ? '分支过多，仅检查了主要路径。' : 'Many branches; only primary paths were checked.'}</p>}
          {!issues.length && validation?.valid && <p>{zh ? '没有发现问题，可以导出。' : 'No blocking issues.'}</p>}
          {issues.map(issue => <div key={issue.id}>
            <Button variant="ghost" size="sm" onClick={() => focusIssue(issue.nodeId)}>{issue.message} · {issue.fixHint}</Button>
          </div>)}
        </div>}
        {mode === 'edit' ? (
          <div className="otv-ig-workspace" data-testid="studio-editor" inert={busy}
            style={{ ...scroll, flex: 1, display: 'grid', gridTemplateColumns: 'minmax(min(230px, 25%), 21%) minmax(0, 1fr) minmax(min(290px, 33%), 26%)', gridTemplateRows: 'minmax(300px, 1fr)' }}>
            <StoryVariablesAndDiagnostics projectAssets={projectAssets} story={story} locale={locale} validation={validation} simulation={simulation}
              simulating={simulating} onChangeStory={edit} onFocusNode={setSelected} onFixTiming={fixTiming} onPlayPath={launch}
              onRunFullSimulation={() => run(async () => {
                trackUiClick('interactive', 'run_simulation', { work_id: projectId });
                setSimulating(true);
                try {
                  const result = await interactiveApi.simulateStory(projectId, story.id, { enumerateAll: true });
                  setSimulation(result.simulation);
                } finally {
                  setSimulating(false);
                }
              })} />
            {graph}
            <StoryNodeInspector key={`${selected}:${productionOpen}`} initialTab={inspectorTab}
              generating={generatingNodeId === selected} onGenerateNodeMedia={generateNodeMedia}
              onLinkNodeToCanvas={linkNodeToCanvas} onSyncNodeFromCanvas={syncNodeFromCanvas}
              story={story} node={node} validation={validation} locale={locale}
              projectAssets={projectAssets ?? []} lastSwapReport={swap} onChangeStory={edit}
              onRenderNodeVideo={renderVideos}
              onPlayFromNode={launch} onDuplicateNode={duplicate} onDeleteNode={remove} onFixTiming={fixTiming}
              onSwapMedia={(id, media) => run(async () => {
                trackUiClick('interactive', 'swap_media', { work_id: projectId, option_value: media.kind });
                const result = await interactiveApi.swapNodeMedia(projectId, story.id, id, media);
                apply(result.story);
                setSwap(result.report);
              })} onRevertMedia={id => run(async () => apply((await interactiveApi.revertNodeMedia(projectId, story.id, id)).story))} />
          </div>
        ) : mode === 'split' ? (
          <div className="otv-ig-split" data-testid="studio-split"
            style={{ ...scroll, flex: 1, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gridTemplateRows: 'minmax(300px, 1fr)' }}>
            {graph}
            <div style={scroll}>
              <InteractivePlayer ref={player} story={story} mode="author_debug" sessionKey={String(debug.key)}
                initialStartNodeId={debug.start} initialVariables={debug.variables} locale={locale}
                onSessionChange={next => setSession(previous => previous?.nextSeq === next.nextSeq && previous.status === next.status ? previous : next)} />
              {session && <InteractiveDebuggerPanel story={story} session={session} onLaunchDebug={launch}
                onRewindNode={id => player.current?.rewind(id)} locale={locale} />}
            </div>
          </div>
        ) : (
          <InteractivePlayer story={story} mode="player" locale={locale} onExit={() => switchMode('edit')} />
        )}
        {blocked && <ExportIssues report={blocked.report} zh={zh} onFocus={focusIssue}
          onClose={() => setBlocked(undefined)} onRetry={() => exportFilm(blocked.format, true)} />}
      </>}
    </section>
  );
}
