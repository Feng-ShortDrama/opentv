import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Button } from 'open-design-ui/button';
import { Badge } from 'open-design-ui/badge';
import { Divider } from 'open-design-ui/divider';
import RiAddLine from 'open-design-ui/icons/add-line';
import RiDownloadLine from 'open-design-ui/icons/download-line';
import RiSaveLine from 'open-design-ui/icons/save-line';
import RiFilmLine from 'open-design-ui/icons/film-line';
import RiUploadLine from 'open-design-ui/icons/upload-line';
import RiVideoAddLine from 'open-design-ui/icons/video-add-line';
import { INTERACTIVE_TEMPLATES } from '@shared/interactive-templates';
import { validateInteractiveStory } from '@shared/interactive-validator';
import type {
  InteractiveExportOptions, InteractiveStoryDocument, InteractiveStorySummary, MediaSwapReport,
  PlaySessionState, SimulationResult, StoryVariableMap, ValidationReport,
} from '@shared/interactive-types';
import { interactiveApi, InteractiveExportBlockedError } from '@/api/interactive';
import { buildWorkspacePath } from '@/router/paths';
import { useAppStore } from '@/store/useAppStore';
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
        {report.budgetExceeded && <p>{zh ? '路径过多，未完成校验。' : 'Path budget exceeded. Validation is incomplete.'}</p>}
        {report.issues.map(issue => (
          <div key={issue.id}>
            <strong>{issue.message}</strong>
            <p>{issue.fixHint}</p>
            <Button size="sm" variant="outline" onClick={() => onFocus(issue.nodeId)}>{zh ? '定位修复' : 'Locate issue'}</Button>
          </div>
        ))}
        {canAllowPlaceholders && (
          <label><input type="checkbox" data-testid="interactive-allow-placeholders" checked={allow}
            onChange={event => setAllow(event.target.checked)} /> {zh ? '允许分镜占位试玩导出' : 'Allow storyboard placeholders for a test export'}</label>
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
  const pushToast = useAppStore(state => state.pushToast);
  const setViewMode = useAppStore(state => state.setViewMode);
  const saves = useAppStore(state => state.canvasSaves);
  const canvas = canvasId || activeCanvasId || undefined;
  const [stories, setStories] = useState<InteractiveStorySummary[]>([]);
  const [story, setStory] = useState<Story | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rendering, setRendering] = useState(false);
  const manifestFile = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState<'saved' | 'pending' | 'failed'>('saved');
  const queryMode = params.get('mode');
  const [mode, setMode] = useState<Mode>(queryMode === 'play' ? 'play' : queryMode === 'split' ? 'split' : 'edit');
  const [selected, setSelected] = useState<string | null>(null);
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
  const validation = useMemo(() => story && validateInteractiveStory(story, { strictMedia: true }), [story]);
  const featured = INTERACTIVE_TEMPLATES.find(item => item.featured) ?? INTERACTIVE_TEMPLATES[0];
  const saveKey = `interactive:${projectId}:${story?.id}`;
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
    return () => {
      if (latest.current) {
        void saves.flush(`interactive:${projectId}:${latest.current.id}`);
      }
    };
  }, [projectId, saves]);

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
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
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
        throw new Error(zh ? '无法解析 JSON，请选择有效的 story.json 或 play.json。' : 'Select a valid story.json or play.json file.');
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
        const rendered = result.renderedNodeIds.length;
        const skipped = result.skippedNodeIds.length;
        pushToast(zh ? `已合成 ${rendered} 个视频，跳过 ${skipped} 个节点` : `Videos rendered: ${rendered} · Scenes skipped: ${skipped}`, 'success');
      } finally {
        setRendering(false);
      }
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
    if (!story || !window.confirm(zh ? '删除此节点？指向它的分支需重新连接。' : 'Delete this scene? Incoming branches will need reconnecting.')) return;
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
      onClick={() => create({ mode: 'canvas' })}>{zh ? '从当前画布一键转互动影游' : 'Import current canvas'}</Button>
  );
  const importJson = <>
    <input type="file" hidden accept=".json,application/json" ref={manifestFile} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file) importManifest(file);
    }} />
    <Button size="sm" variant="secondary" disabled={busy} icon={<RiUploadLine />} data-testid="studio-import-manifest"
      title="OpenTV story.json / kubeeIVTree play.json" onClick={() => manifestFile.current?.click()}>
      {zh ? '导入清单' : 'Import JSON'}
    </Button>
  </>;
  const blank = <Button size="sm" disabled={busy} variant="outline" icon={<RiAddLine />} data-testid="studio-new-blank"
    onClick={() => create({ mode: 'blank' })}>{zh ? '空白新建' : 'New blank film'}</Button>;
  const modes = { edit: zh ? '剧情编排' : 'Compose', split: zh ? '分屏试玩' : 'Split preview', play: zh ? '沉浸试玩' : 'Play' };
  const saveLabel = zh ? { saved: '已保存', pending: '保存中…', failed: '未保存' }
    : { saved: 'Saved', pending: 'Saving…', failed: 'Unsaved' };
  const issues = validation?.issues.filter(issue => issue.severity === 'error') ?? [];
  const fixTiming = (id: string) => run(async () => {
    if (story) apply((await interactiveApi.fixNodeTiming(projectId, story.id, id)).story);
  });
  const graph = story && <StoryGraphCanvas story={story} locale={locale} validation={validation}
    selectedNodeId={selected} activePlayNodeId={mode === 'split' ? session?.currentNodeId : undefined}
    onChangeStory={edit} onPlayFromNode={launch} onSelectNode={setSelected} />;
  return (
    <section className="otv-ig-studio" data-testid="interactive-studio" data-mode={mode}
      style={{ minWidth: 0, minHeight: 0, height: '100%', flex: 1, display: 'flex', flexDirection: 'column' }}>
      <header className="otv-ig-toolbar" style={{ ...row, padding: 'var(--od-space-8)' }}>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => back('canvas')}>{zh ? '节点画布' : 'Node canvas'}</Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => back('storyboard')}>{zh ? '故事板' : 'Storyboard'}</Button>
        <strong>{zh ? '互动影游' : 'Interactive film'}</strong>
        {!!stories.length && <select className="otv-ig-select" aria-label={zh ? '选择影游' : 'Select film'}
          data-testid="studio-story-select" value={story?.id ?? ''} disabled={busy || loading} style={{ maxWidth: 200 }}
          onChange={event => { const id = event.target.value; void run(() => open(id)); }}>
          {!story && <option value="" disabled>{zh ? '选择影游' : 'Select film'}</option>}
          {stories.map(item => <option key={item.id} value={item.id}>{item.id === story?.id ? story.title : item.title}</option>)}
        </select>}
        {story && <>
          <Divider orientation="vertical" />
          <div role="group" aria-label={zh ? '工作模式' : 'Studio mode'} style={row}>
            {(['edit', 'split', 'play'] as const).map(item => <Button key={item} size="sm"
              data-testid={`studio-mode-${item}`} aria-pressed={mode === item} disabled={busy}
              variant={mode === item ? 'primary' : 'secondary'} onClick={() => switchMode(item)}>{modes[item]}</Button>)}
          </div>
          <Button size="sm" variant="outline" data-testid="studio-aspect" disabled={busy}
            onClick={() => edit({ ...story, aspectRatio: story.aspectRatio === '16:9' ? '9:16' : '16:9' })}>
            {story.aspectRatio}
          </Button>
          <Button size="sm" variant="ghost" data-testid="studio-validation" onClick={() => {
            setMode('edit');
            setShowIssues(!showIssues);
          }}>
            <Badge dot variant={validation?.valid ? 'success' : 'warning'} />
            {validation?.budgetExceeded ? (zh ? '未完整验证' : 'Incomplete')
              : issues.length ? (zh ? `${issues.length} 项错误` : `${issues.length} errors`) : (zh ? '校验通过' : 'Validated')}
          </Button>
          <span role="status" data-testid="studio-save-status">{saveLabel[saving]}</span>
          <Button size="sm" variant="secondary" icon={<RiVideoAddLine />} disabled={busy} loading={rendering}
            data-testid="studio-render-videos" onClick={() => void renderVideos()}>
            {rendering ? (zh ? '正在合成…' : 'Rendering…') : (zh ? '合成动态视频' : 'Render videos')}
          </Button>
          <Button size="sm" variant="outline" icon={<RiSaveLine />} disabled={busy} data-testid="studio-save"
            onClick={() => void run(() => pushToast(zh ? '已保存' : 'Saved', 'success'))}>{zh ? '保存' : 'Save'}</Button>
        </>}
      </header>
      {loading ? <p>{zh ? '正在载入剧情…' : 'Loading story…'}</p> : loadError ? (
        <div role="alert">{loadError} <Button onClick={() => setReload(reload + 1)}>{zh ? '重试' : 'Retry'}</Button></div>
      ) : !story ? (
        <div className="otv-ig-empty" data-testid="studio-empty"
          style={{ ...stack, ...scroll, maxWidth: 660, margin: 'auto', padding: 'var(--od-space-24)' }}>
          <h2>{zh ? '从第一段分镜开始试玩' : 'Start playing from your first storyboard'}</h2>
          {importCanvas}
          {importJson}
          <Button data-testid="studio-create-featured" disabled={busy} onClick={() => create({ mode: 'template', templateId: featured.id })}>
            {zh ? '载入 12 节点样片《午夜末班车》' : 'Load the 12-scene Midnight Train demo'}
          </Button>
          {blank}
          <Divider />
          {script}
        </div>
      ) : <>
        {mode === 'edit' && <div style={{ ...row, padding: 'var(--od-space-8)' }}>
          <input className="otv-ig-input" aria-label={zh ? '影游标题' : 'Film title'} value={story.title}
            data-testid="studio-title" disabled={busy} onChange={event => edit({ ...story, title: event.target.value })} />
          {blank}
          <select data-testid="studio-template" className="otv-ig-select" aria-label={zh ? '从模板新建' : 'New from template'}
            disabled={busy} value="" onChange={event => create({ mode: 'template', templateId: event.target.value })}>
            <option value="" disabled>{zh ? '从模板新建' : 'New from template'}</option>
            {INTERACTIVE_TEMPLATES.map(template => <option key={template.id} value={template.id}>{template.title}</option>)}
          </select>
          {importCanvas}
          {importJson}
          <Button size="sm" variant="secondary" onClick={() => setShowScript(!showScript)}>{zh ? '导入剧本' : 'Import script'}</Button>
          <Button size="sm" variant="outline" data-testid="studio-export-html" icon={<RiDownloadLine />} disabled={busy}
            onClick={() => exportFilm('html')}>{zh ? '导出独立 HTML' : 'Export HTML'}</Button>
          <Button size="sm" variant="outline" data-testid="studio-export-zip" icon={<RiDownloadLine />} disabled={busy}
            onClick={() => exportFilm('zip')}>{zh ? '导出离线 ZIP 包' : 'Export offline ZIP'}</Button>
        </div>}
        {showScript && mode === 'edit' && script}
        {showIssues && mode === 'edit' && <div data-testid="studio-issues" role="region" style={{ ...scroll, maxHeight: '22dvh' }}>
          {validation?.budgetExceeded && <p>{zh ? '超出路径预算，未完整验证。' : 'Validation stopped at the path limit.'}</p>}
          {!issues.length && validation?.valid && <p>{zh ? '未发现阻断问题。' : 'No blocking issues.'}</p>}
          {issues.map(issue => <div key={issue.id}>
            <Button variant="ghost" size="sm" onClick={() => focusIssue(issue.nodeId)}>{issue.message} · {issue.fixHint}</Button>
          </div>)}
        </div>}
        {mode === 'edit' ? (
          <div className="otv-ig-workspace" data-testid="studio-editor" inert={busy}
            style={{ ...scroll, flex: 1, display: 'grid', gridTemplateColumns: 'minmax(min(230px, 25%), 21%) minmax(0, 1fr) minmax(min(290px, 33%), 26%)', gridTemplateRows: 'minmax(300px, 1fr)' }}>
            <StoryVariablesAndDiagnostics story={story} locale={locale} validation={validation} simulation={simulation}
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
            <StoryNodeInspector key={selected} story={story} node={node} validation={validation} locale={locale}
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
