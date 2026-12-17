import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { Badge } from 'open-design-ui/badge';
import { Divider } from 'open-design-ui/divider';
import RiAddLine from 'open-design-ui/icons/add-line';
import RiEditLine from 'open-design-ui/icons/edit-line';
import RiPlayFill from 'open-design-ui/icons/play-fill';
import RiGitBranchLine from 'open-design-ui/icons/git-branch-line';
import RiUploadLine from 'open-design-ui/icons/upload-line';
import RiDeleteBinLine from 'open-design-ui/icons/delete-bin-line';
import { INTERACTIVE_TEMPLATES } from '@shared/interactive-templates';
import type { InteractiveStorySummary } from '@shared/interactive-types';
import { interactiveApi } from '@/api/interactive';
import { productMediaUrl } from '@/api/transport';
import { SelectDropdown } from '@/components/common/SelectDropdown';
import { buildWorkspacePath } from '@/router/paths';
import { useAppStore } from '@/store/useAppStore';
import { trackUiClick } from '@/tracking/tracert';
import { difficultyLabels, TemplateTopologyPreview } from './TemplateTopologyPreview';
import './interactive.css';

const HUB_POSTERS = [
  { name: 'midnight-station', focus: '50% 28%' },
  { name: 'game-cyber-boss', focus: '50% 34%' },
  { name: 'palace-reborn', focus: '50% 26%' },
  { name: 'game-fantasy-fork', focus: '50% 34%' },
  { name: 'neon-rain', focus: '50% 28%' },
  { name: 'game-anime-mystery', focus: '50% 24%' },
  { name: 'rooftop-sunset', focus: '50% 36%' },
  { name: 'game-pixel-dungeon', focus: '50% 48%' },
] as const;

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
      <h3>{zh ? '导入剧本' : 'Import script'}</h3>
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

function TemplateLibrary({ zh, busy, onCreate }: { zh: boolean; busy: boolean; onCreate: (id: string) => void }) {
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [ratio, setRatio] = useState('');
  const categories = new Set(INTERACTIVE_TEMPLATES.flatMap(item => item.category ? [item.category] : []));
  const templates = INTERACTIVE_TEMPLATES.filter(item =>
    (!kind || kind === (item.kind ?? 'playable')) && (!category || category === item.category)
    && (!difficulty || difficulty === (item.difficulty ?? 'beginner')) && (!ratio || ratio === item.aspectRatio));
  const all = zh ? '全部' : 'All';
  function pills(label: string, options: Record<string, string>, value: string, select: (id: string) => void) {
    return <div role="group" aria-label={label} style={{ ...row, gap: 'var(--od-space-6)' }}>
      {Object.entries(options).map(([id, text]) => <Button key={id} size="sm" variant={value === id ? 'secondary' : 'ghost'}
        aria-pressed={value === id} onClick={() => select(id)} style={{ borderRadius: 'var(--otv-radius-pill)' }}>
        {text}
      </Button>)}
    </div>;
  }
  return <section className="otv-ig-stack">
    <h2>{zh ? '互动模板' : 'Interactive Templates'}</h2>
    <div style={{ ...row, justifyContent: 'space-between' }}>
      {pills(zh ? '类型' : 'Type', { '': all, playable: zh ? '成品样片' : 'Samples', skeleton: zh ? '结构模板' : 'Templates' }, kind, setKind)}
      <div style={row}>
        <SelectDropdown variant="outline" ariaLabel={zh ? '难度' : 'Difficulty'} value={difficulty} onValueChange={setDifficulty}
          options={[{ value: '', label: zh ? '全部难度' : 'All levels' }, ...Object.entries(difficultyLabels(zh)).map(([value, label]) => ({ value, label }))]} />
        <SelectDropdown variant="outline" ariaLabel={zh ? '画幅' : 'Aspect ratio'} value={ratio} onValueChange={setRatio}
          options={[{ value: '', label: zh ? '全部画幅' : 'All ratios' }, { value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16' }]} />
      </div>
    </div>
    {pills(zh ? '分类' : 'Category', { '': all, ...Object.fromEntries(Array.from(categories, name => [name, name])) }, category, setCategory)}
    {!templates.length && <div className="otv-ig-empty" role="status">
      {zh ? '没有符合条件的模板。' : 'No matching templates. '}
      <Button size="sm" variant="ghost" onClick={() => { setKind(''); setCategory(''); setDifficulty(''); setRatio(''); }}>
        {zh ? '清空筛选' : 'Clear filters'}
      </Button>
    </div>}
    <div className="otv-ig-templates" style={{ ...grid, gridTemplateColumns: 'repeat(auto-fill,minmax(min(320px,100%),1fr))' }}>
      {templates.map(template => (
        <article key={template.id} className="otv-ig-card" style={{ ...panel, padding: 'var(--od-space-16)' }}>
          <TemplateTopologyPreview template={template} zh={zh} />
          <div style={row}>
            <h3>{template.title}</h3>
            {template.category && <span className="otv-ig-chip">{template.category}</span>}
          </div>
          <p>{template.description}</p>
          <div className="otv-ig-stack">
            <span>{zh ? `${template.nodeCount} 个片段 · ${template.interactionCount ?? '—'} 次互动 · ${template.endingCount} 个结局`
              : `${template.nodeCount} scenes · ${template.interactionCount ?? '—'} interactions · ${template.endingCount} endings`}</span>
            <small>{template.tags.join(' · ')}</small>
          </div>
          <Button variant="secondary" data-testid={`interactive-template-${template.id}`} disabled={busy} onClick={() => onCreate(template.id)}>
            {template.kind === 'skeleton' ? (zh ? '使用模板' : 'Use template') : (zh ? '体验样片' : 'Try sample')}
          </Button>
        </article>
      ))}
    </div>
  </section>;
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
  const latestStory = stories?.[0];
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
      const owner = await createProject({
        name: template?.title ?? body.title ?? (zh ? '未命名互动影游' : 'Untitled interactive film'),
        aspectRatio: template?.aspectRatio ?? '16:9', launchAgent: false,
      });
      const { story } = await interactiveApi.createStory(owner.id, body);
      open(owner.id, story.id);
    });
  }
  function counts(item: { aspectRatio: string; nodeCount: number; endingCount: number }) {
    return zh ? `${item.aspectRatio} · ${item.nodeCount} 个片段 · ${item.endingCount} 个结局`
      : `${item.aspectRatio} · ${item.nodeCount} scenes · ${item.endingCount} endings`;
  }
  const myStoriesSection = (loadError || (stories && stories.length > 0)) && (
    <section className="otv-ig-stack">
      <h2>{zh ? '我的互动影游' : 'My interactive films'}</h2>
      <div className="otv-ig-library" data-testid="interactive-story-list" style={grid}>
        {loadError ? (
          <Button variant="outline" onClick={() => setReload(reload + 1)}>{zh ? '加载失败，点击重试' : 'Load failed. Retry'}</Button>
        ) : stories?.map(item => (
          <article key={`${item.projectId}:${item.id}`} className="otv-ig-card" style={panel} data-testid={`interactive-story-${item.id}`}>
            <small>{item.projectName ?? item.projectId}</small>
            <h3>{item.title}</h3>
            <span>{counts(item)}</span>
            <span style={row}>
              <Badge dot variant={item.publishable ? 'success' : 'warning'} />
              {item.publishable ? (zh ? '可发布' : 'Ready')
                : item.errorCount ? (zh ? `待修复 ${item.errorCount} 项` : `${item.errorCount} issues`) : (zh ? '待检查' : 'Review needed')}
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
      </div>
    </section>
  );
  return (
    <div className="otv-ig-hub" data-testid="interactive-hub">
      <header className="otv-ig-hub-hero" aria-labelledby="otv-ig-hub-title">
        <div className="otv-ig-poster-strip" aria-hidden="true">
          <div className="otv-ig-poster-track" style={{ '--poster-count': HUB_POSTERS.length } as CSSProperties}>
            {[0, 1].map(copy => (
              <div className="otv-ig-poster-set" key={copy}>
                {HUB_POSTERS.map(({ name, focus }) => (
                  <img
                    key={name}
                    src={productMediaUrl(`/interactive-posters/${name}.webp`)}
                    style={{ objectPosition: focus }}
                    alt=""
                    decoding="async"
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="otv-ig-hub-intro">
          <h1 id="otv-ig-hub-title">{zh ? '互动影游' : 'Interactive Film'}</h1>
          <p>{zh ? '选模板、编分支、一键出片，创作可看可玩的互动故事。' : 'Pick a template, shape branches, and generate playable interactive films.'}</p>
        </div>
        <div className="otv-ig-hub-actions">
          {latestStory && (
            <Button icon={<RiEditLine />} data-testid="interactive-resume-latest" disabled={busy}
              onClick={() => open(latestStory.projectId, latestStory.id)}>
              {zh ? `继续编辑《${latestStory.title}》` : `Continue “${latestStory.title}”`}
            </Button>
          )}
          <Button variant={latestStory ? 'secondary' : 'primary'} icon={<RiPlayFill />} data-testid="interactive-create-featured"
            disabled={busy} onClick={() => create({ mode: 'template', templateId: featured.id })}>
            {zh ? '体验样片《午夜末班车》' : 'Try The Midnight Train'}
          </Button>
          <Button variant="secondary" icon={<RiAddLine />} data-testid="interactive-create-blank"
            disabled={busy} onClick={() => create({ mode: 'blank' })}>{zh ? '新建空白' : 'New blank'}</Button>
          <Button variant="secondary" onClick={() => scriptPanel.current?.querySelector('textarea')?.focus()}>
            {zh ? '导入剧本' : 'Import script'}
          </Button>
          <Button variant="secondary" onClick={() => canvasPanel.current?.scrollIntoView({ block: 'center' })}>
            {zh ? '从画布导入' : 'Import from canvas'}
          </Button>
        </div>
      </header>
      <div className="otv-ig-hub-body">
        {myStoriesSection}
        <TemplateLibrary zh={zh} busy={busy} onCreate={templateId => create({ mode: 'template', templateId })} />
        <Divider />
        <div style={grid}>
          <section ref={canvasPanel} className="otv-ig-card" style={panel}>
            <h3>{zh ? '从已有画布导入' : 'Import from a canvas'}</h3>
            <SelectDropdown
              testId="interactive-project"
              variant="outline"
              size="sm"
              ariaLabel={zh ? '选择项目' : 'Select project'}
              placeholder={zh ? '还没有可导入的项目' : 'No projects to import'}
              disabled={busy || !projects.length}
              value={project?.id ?? ''}
              style={{ width: '100%' }}
              options={projects.map(item => ({ value: item.id, label: item.name }))}
              onValueChange={nextId => { setProjectId(nextId); setCanvasId(''); }}
            />
            <SelectDropdown
              testId="interactive-canvas"
              variant="outline"
              size="sm"
              ariaLabel={zh ? '项目画布' : 'Project canvas'}
              placeholder={zh ? '没有可用画布' : 'No canvases available'}
              disabled={busy || !canvas}
              value={canvas?.id ?? ''}
              style={{ width: '100%' }}
              options={(project?.canvases ?? []).map(item => ({ value: item.id, label: item.name }))}
              onValueChange={setCanvasId}
            />
            <Button data-testid="interactive-import-canvas" disabled={!project || !canvas || busy} onClick={() => void run(async () => {
              trackUiClick('interactive', 'import_canvas', { work_id: project.id, trigger: 'hub' });
              const { story } = await interactiveApi.importFromCanvas(project.id, { canvasId: canvas.id });
              open(project.id, story.id, false, canvas.id);
            })}>{zh ? '导入并创建' : 'Import & create'}</Button>
          </section>
          <section ref={scriptPanel} className="otv-ig-card" style={panel}>
            <ScriptImport zh={zh} busy={busy} onImport={(scriptText, title) => create({ mode: 'script', scriptText, title })} />
          </section>
        </div>
      </div>
    </div>
  );
}
