import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { Badge } from 'open-design-ui/badge';
import { Divider } from 'open-design-ui/divider';
import RiAddLine from 'open-design-ui/icons/add-line';
import RiFilmLine from 'open-design-ui/icons/film-line';
import RiPlayFill from 'open-design-ui/icons/play-fill';
import RiGitBranchLine from 'open-design-ui/icons/git-branch-line';
import RiUploadLine from 'open-design-ui/icons/upload-line';
import RiDeleteBinLine from 'open-design-ui/icons/delete-bin-line';
import { INTERACTIVE_TEMPLATES } from '@shared/interactive-templates';
import type { InteractiveStorySummary } from '@shared/interactive-types';
import { interactiveApi } from '@/api/interactive';
import { buildWorkspacePath } from '@/router/paths';
import { useAppStore } from '@/store/useAppStore';
import { trackUiClick } from '@/tracking/tracert';
import './interactive.css';

const row: CSSProperties = { display: 'flex', gap: 'var(--od-space-10)', alignItems: 'center', flexWrap: 'wrap' };
const grid: CSSProperties = { display: 'grid', gap: 'var(--od-space-16)', gridTemplateColumns: 'repeat(auto-fit,minmax(min(320px,100%),1fr))' };
const panel: CSSProperties = { display: 'grid', gap: 'var(--od-space-12)', alignContent: 'start', padding: 'var(--od-space-20)',
  background: 'var(--otv-surface-1)', border: '1px solid var(--otv-border-subtle)', borderRadius: 'var(--otv-radius-lg)' };

export function ScriptImport({ zh, busy, onImport }: {
  zh: boolean;
  busy: boolean;
  onImport: (scriptText: string, title?: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState(false);
  return (
    <div className="otv-ig-script" style={{ display: 'grid', gap: 'var(--od-space-12)' }}>
      <h3>{zh ? '导入 TXT / Markdown 剧本' : 'Import a TXT or Markdown script'}</h3>
      <input ref={fileInput} data-testid="interactive-script-file" type="file" hidden accept=".txt,.md,.markdown,text/plain,text/markdown"
        onChange={async event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          setReading(true);
          setError(false);
          try {
            setText(await file.text());
            setTitle(file.name.replace(/\.[^.]+$/, ''));
          } catch {
            setError(true);
          } finally {
            setReading(false);
          }
        }} />
      <textarea className="otv-ig-textarea" data-testid="interactive-script-text" rows={5}
        aria-label={zh ? '剧本内容' : 'Script'} disabled={reading || busy} value={text}
        onChange={event => setText(event.target.value)}
        placeholder={zh ? '## 站台\n末班车进站了。\n- 上车 → 车厢\n- 离开 → 街角' : '## Platform\nThe last train arrives.\n- Board → Carriage\n- Leave → Street'} />
      {error && <span role="alert">{zh ? '文件读取失败，请重试或直接粘贴剧本。' : 'File unavailable. Try again or paste the script.'}</span>}
      <div style={row}>
        <Button variant="secondary" icon={<RiUploadLine />} disabled={busy || reading} onClick={() => fileInput.current?.click()}>
          {zh ? '选择文件' : 'Choose file'}
        </Button>
        <Button data-testid="interactive-import-script" icon={<RiGitBranchLine />} disabled={busy || reading || !text.trim()}
          onClick={() => onImport(text.trim(), title || undefined)}>{zh ? '生成剧情树' : 'Build story tree'}</Button>
      </div>
    </div>
  );
}

export function InteractiveHubView() {
  const zh = useAppStore(state => state.locale === 'zh-CN');
  const projects = useAppStore(state => state.projects);
  const activeProjectId = useAppStore(state => state.activeProjectId);
  const createProject = useAppStore(state => state.createProject);
  const pushToast = useAppStore(state => state.pushToast);
  const navigate = useNavigate();
  const [stories, setStories] = useState<InteractiveStorySummary[]>();
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [projectId, setProjectId] = useState(activeProjectId);
  const [canvasId, setCanvasId] = useState('');
  const canvasPanel = useRef<HTMLElement>(null);
  const scriptPanel = useRef<HTMLElement>(null);
  const project = projects.find(item => item.id === projectId) ?? projects[0];
  const canvas = project?.canvases.find(item => item.id === (canvasId || project.activeCanvasId)) ?? project?.canvases[0];
  const featured = INTERACTIVE_TEMPLATES.find(template => template.featured) ?? INTERACTIVE_TEMPLATES[0];
  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    interactiveApi.listAllStories().then(result => {
      if (!cancelled) setStories(result.stories);
    }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [reload]);

  function open(owner: string, id: string, play = false, targetCanvasId?: string) {
    const params = new URLSearchParams({ story: id });
    if (play) {
      params.set('mode', 'play');
      trackUiClick('interactive', 'play_story', { work_id: owner, trigger: 'hub' });
    }
    void navigate(`${buildWorkspacePath(owner, 'interactive', targetCanvasId)}?${params}`);
  }
  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await operation();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : (zh ? '操作失败，请重试' : 'Operation failed. Try again.'), 'error');
    } finally {
      setBusy(false);
    }
  }
  function create(body: Parameters<typeof interactiveApi.createStory>[1]) {
    trackUiClick('interactive', 'create_story', { option_value: body.mode, trigger: 'hub' });
    void run(async () => {
      const template = INTERACTIVE_TEMPLATES.find(item => item.id === body.templateId);
      const owner = project ?? await createProject({
        name: template?.title ?? body.title ?? (zh ? '互动影游' : 'Interactive film'),
        aspectRatio: template?.aspectRatio ?? '16:9', launchAgent: false,
      });
      const { story } = await interactiveApi.createStory(owner.id, body);
      open(owner.id, story.id);
    });
  }
  function counts(item: { aspectRatio: string; nodeCount: number; endingCount: number }) {
    return zh ? `${item.aspectRatio} · ${item.nodeCount} 个节点 · ${item.endingCount} 个结局`
      : `${item.aspectRatio} · ${item.nodeCount} scenes · ${item.endingCount} endings`;
  }
  return (
    <div className="otv-ig-hub" data-testid="interactive-hub" style={{ height: '100%', overflow: 'auto' }}>
      <div style={{ maxWidth: 1200, marginInline: 'auto', padding: 'var(--od-space-24)', display: 'grid', gap: 'var(--od-space-24)' }}>
        <header className="otv-ig-hero" style={{ ...panel, background: 'linear-gradient(120deg, var(--otv-accent-soft), var(--otv-surface-1))' }}>
          <strong style={row}><RiFilmLine /> OpenTV × OpenGame</strong>
          <h1>{zh ? '分镜阶段即可试玩的互动影游工作台' : 'Play your interactive film from the first storyboard'}</h1>
          <div style={row}>
            <Button icon={<RiPlayFill />} data-testid="interactive-create-featured" disabled={busy}
              onClick={() => create({ mode: 'template', templateId: featured.id })}>
              {zh ? '创建样片《午夜末班车》' : 'Create The Midnight Train'}
            </Button>
            <Button variant="secondary" icon={<RiAddLine />} data-testid="interactive-create-blank"
              disabled={busy} onClick={() => create({ mode: 'blank' })}>{zh ? '新建空白影游' : 'New blank film'}</Button>
            <Button variant="outline" onClick={() => scriptPanel.current?.querySelector('textarea')?.focus()}>
              {zh ? '导入 TXT / MD 剧本' : 'Import script'}
            </Button>
            <Button variant="outline" onClick={() => canvasPanel.current?.scrollIntoView({ block: 'center' })}>
              {zh ? '从 OpenTV 画布导入' : 'Import from OpenTV'}
            </Button>
          </div>
          {project ? <label style={row}>{zh ? '保存到项目' : 'Save to project'}
            <select data-testid="interactive-project" className="otv-ig-select" disabled={busy} value={project.id}
              onChange={event => { setProjectId(event.target.value); setCanvasId(''); }}>
              {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label> : <small>{zh ? '创建时会自动新建 OpenTV 项目。' : 'A new OpenTV project will be created automatically.'}</small>}
        </header>
        <h2>{zh ? '内置可玩样片' : 'Playable templates'}</h2>
        <section className="otv-ig-templates" style={grid}>
          {INTERACTIVE_TEMPLATES.map(template => (
            <article key={template.id} className="otv-ig-card" style={panel}>
              <small>{template.tags.join(' · ')}</small>
              <h3>{template.title}</h3>
              <p>{template.description}</p>
              <span>{counts(template)}</span>
              <Button variant="secondary" data-testid={`interactive-template-${template.id}`} disabled={busy}
                onClick={() => create({ mode: 'template', templateId: template.id })}>{zh ? '使用此样片' : 'Use template'}</Button>
            </article>
          ))}
        </section>
        <div style={grid}>
          <section ref={canvasPanel} className="otv-ig-card" style={panel}>
            <h3>{zh ? '从短剧画布创建' : 'Start from a drama canvas'}</h3>
            <p>{project?.name ?? (zh ? '还没有可导入的项目' : 'No projects to import')}</p>
            <select className="otv-ig-select" data-testid="interactive-canvas" aria-label={zh ? '项目画布' : 'Project canvas'}
              disabled={busy || !canvas} value={canvas?.id ?? ''} onChange={event => setCanvasId(event.target.value)}>
              {project?.canvases.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <Button data-testid="interactive-import-canvas" disabled={!canvas || busy} onClick={() => void run(async () => {
              trackUiClick('interactive', 'import_canvas', { work_id: project.id, trigger: 'hub' });
              const { story } = await interactiveApi.importFromCanvas(project.id, { canvasId: canvas.id });
              open(project.id, story.id, false, canvas.id);
            })}>{zh ? '一键转互动影游' : 'Create interactive film'}</Button>
          </section>
          <section ref={scriptPanel} className="otv-ig-card" style={panel}>
            <ScriptImport zh={zh} busy={busy} onImport={(scriptText, title) => create({ mode: 'script', scriptText, title })} />
          </section>
        </div>
        <Divider />
        <h2>{zh ? '我的互动影游' : 'My interactive films'}</h2>
        <section className="otv-ig-library" data-testid="interactive-story-list" style={grid}>
          {loadError ? <Button variant="outline" onClick={() => setReload(reload + 1)}>{zh ? '加载失败，点击重试' : 'Load failed. Retry'}</Button>
            : !stories ? <span>{zh ? '正在加载…' : 'Loading…'}</span>
            : !stories.length && <p>{zh ? '还没有互动影游，选一部样片开始吧。' : 'Choose a template to create your first interactive film.'}</p>}
          {stories?.map(item => (
            <article key={`${item.projectId}:${item.id}`} className="otv-ig-card" style={panel} data-testid={`interactive-story-${item.id}`}>
              <small>{item.projectName ?? item.projectId}</small>
              <h3>{item.title}</h3>
              <span>{counts(item)}</span>
              <span style={row}>
                <Badge dot variant={item.publishable ? 'success' : 'warning'} />
                {item.publishable ? (zh ? '校验通过' : 'Validated')
                  : item.errorCount ? (zh ? `${item.errorCount} 项错误` : `${item.errorCount} errors`) : (zh ? '待检查' : 'Review needed')}
              </span>
              <div style={row}>
                <Button size="sm" disabled={busy} onClick={() => open(item.projectId, item.id)}>{zh ? '继续编辑' : 'Edit'}</Button>
                <Button size="sm" variant="secondary" icon={<RiPlayFill />} disabled={busy} data-testid={`interactive-play-${item.id}`}
                  onClick={() => open(item.projectId, item.id, true)}>{zh ? '立即试玩' : 'Play now'}</Button>
                <IconButton variant="ghost" icon={<RiDeleteBinLine />} disabled={busy} aria-label={zh ? '删除影游' : 'Delete film'}
                  data-testid={`interactive-delete-${item.id}`} onClick={() => {
                    if (!window.confirm(zh ? `确定删除《${item.title}》？此操作无法撤销。` : `Permanently delete “${item.title}”?`)) return;
                    void run(async () => {
                      await interactiveApi.deleteStory(item.projectId, item.id);
                      setStories(previous => previous?.filter(story => story.id !== item.id || story.projectId !== item.projectId));
                    });
                  }} />
              </div>
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}
