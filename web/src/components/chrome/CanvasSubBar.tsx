import { useEffect, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Bot,
  ChevronDown,
  DollarSign,
  Download,
  Film,
  Gem,
  LogIn,
  LogOut,
  Plus,
  Redo2,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useAppStore, useI18n } from '../../store/useAppStore';

export function CanvasSubBar({ hostChrome = false }: { hostChrome?: boolean }) {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const projects = useAppStore((s) => s.projects);
  const project = useAppStore((s) => s.getActiveProject());
  const openProject = useAppStore((s) => s.openProject);
  const createProject = useAppStore((s) => s.createProject);
  const activeCanvasId = useAppStore((s) => s.activeCanvasId);
  const syncState = useAppStore((s) => s.syncState);
  const jobs = useAppStore((s) => s.jobs);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const agentDock = useAppStore((s) => s.agentDock);
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);

  const updateProject = useAppStore((s) => s.updateProject);
  const openCanvas = useAppStore((s) => s.openCanvas);
  const createCanvas = useAppStore((s) => s.createCanvas);
  const deleteCanvas = useAppStore((s) => s.deleteCanvas);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const cancelJob = useAppStore((s) => s.cancelJob);
  const saveTemplate = useAppStore((s) => s.saveTemplate);
  const setAgentDock = useAppStore((s) => s.setAgentDock);
  const openModal = useAppStore((s) => s.openModal);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
  const logoutOpenDesign = useAppStore((s) => s.logoutOpenDesign);
  const pushToast = useAppStore((s) => s.pushToast);

  const [titleDraft, setTitleDraft] = useState(project?.name ?? '');
  const [showCanvasMenu, setShowCanvasMenu] = useState(false);
  const [showJobsMenu, setShowJobsMenu] = useState(false);
  const [showAvatarMenu, setShowAvatarMenu] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');

  useEffect(() => {
    setTitleDraft(project?.name ?? '');
  }, [project?.id, project?.name]);

  if (!project) return null;

  const canvases = project.canvases ?? [];
  const activeJobs = jobs.filter((j) => j.status === 'running' || j.status === 'queued');

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== project.name) {
      void updateProject(project.id, { name: trimmed });
    } else {
      setTitleDraft(project.name);
    }
  };

  const handlePublishShare = async () => {
    const shareText = `OpenTV Project: ${project.name}\nFolder: ${project.rootDir}\nCanvases: ${canvases.length}`;
    try {
      await navigator.clipboard.writeText(shareText);
      pushToast(
        locale === 'zh-CN' ? '已复制项目分享信息，可前往导出打包 .opentv.zip' : 'Project info copied — open Export to download .opentv.zip',
        'success',
      );
    } catch {
      openModal('export');
    }
  };

  const avatarInitial = accountStatus?.signedIn
    ? (accountStatus.displayName || accountStatus.email || 'O').slice(0, 1).toUpperCase()
    : 'L';

  return (
    <div
      className="otv-row2"
      data-testid="canvas-sub-bar"
      style={hostChrome ? { height: 38, padding: '0 10px' } : undefined}
    >
      <div className="otv-row2-left">
        {!hostChrome && (
          <div className="otv-brand-mark">
            <span className="otv-brand-icon">
              <Film size={14} />
            </span>
            <span>OpenTV</span>
          </div>
        )}

        {hostChrome ? (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <select
              className="otv-select"
              style={{ height: 28, fontSize: 12, maxWidth: 180, padding: '0 8px' }}
              value={project.id}
              onChange={(e) => void openProject(e.target.value)}
              aria-label="Switch project"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="otv-icon-btn"
              style={{ width: 26, height: 26 }}
              title={locale === 'zh-CN' ? '新建项目' : 'New project'}
              onClick={() =>
                void createProject({
                  name: locale === 'zh-CN' ? `短剧画布 ${projects.length + 1}` : `Drama Canvas ${projects.length + 1}`,
                  kind: 'short-drama',
                  aspectRatio: '9:16',
                })
              }
            >
              <Plus size={13} />
            </button>
          </div>
        ) : (
          <input
            className="otv-inline-title"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
            }}
            aria-label="Project title"
            data-testid="project-title-input"
          />
        )}

        <div className="otv-canvas-tabs">
          {canvases.map((c) => {
            const isActive = c.id === activeCanvasId;
            return (
              <button
                key={c.id}
                type="button"
                className={`otv-canvas-tab ${isActive ? 'active' : ''}`}
                onClick={() => void openCanvas(project.id, c.id)}
              >
                <span>{c.name}</span>
                {typeof c.nodeCount === 'number' && (
                  <span className="otv-subtle" style={{ fontSize: 11 }}>
                    {c.nodeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="otv-icon-btn"
          onClick={() => void createCanvas(project.id)}
          title={t.workspace.addCanvas}
          data-testid="add-canvas-btn"
        >
          <Plus size={15} />
        </button>

        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button
            type="button"
            className="otv-icon-btn"
            onClick={() => setShowCanvasMenu((v) => !v)}
            title="Switch canvas"
          >
            <ChevronDown size={14} />
          </button>

          {showCanvasMenu && (
            <div
              className="otv-popover"
              style={{
                position: 'absolute',
                top: 38,
                left: 0,
                width: 240,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {canvases.map((c) => (
                <div key={c.id} className="otv-form-row" style={{ gap: 4 }}>
                  <button
                    type="button"
                    className={`otv-nav-item ${c.id === activeCanvasId ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      setShowCanvasMenu(false);
                      void openCanvas(project.id, c.id);
                    }}
                  >
                    <span className="otv-tab-label">{c.name}</span>
                  </button>
                  {canvases.length > 1 && (
                    <button
                      type="button"
                      className="otv-icon-btn"
                      onClick={() => {
                        setShowCanvasMenu(false);
                        void deleteCanvas(project.id, c.id);
                      }}
                      title={t.app.delete}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
              <div className="otv-divider" style={{ margin: '4px 0' }} />
              <button
                type="button"
                className="otv-nav-item"
                onClick={() => {
                  setShowCanvasMenu(false);
                  void createCanvas(project.id);
                }}
              >
                <Plus size={14} />
                <span>{t.workspace.addCanvas}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="otv-row2-right">
        <button
          type="button"
          className="otv-icon-btn"
          disabled={!canUndo}
          onClick={undo}
          title={`${t.workspace.undo} (Cmd/Ctrl+Z)`}
          data-testid="undo-btn"
        >
          <Undo2 size={14} />
        </button>

        <button
          type="button"
          className="otv-icon-btn"
          disabled={!canRedo}
          onClick={redo}
          title={`${t.workspace.redo} (Cmd/Ctrl+Shift+Z)`}
          data-testid="redo-btn"
        >
          <Redo2 size={14} />
        </button>

        <span
          className={`otv-badge otv-hide-narrow ${syncState === 'synced' ? 'otv-badge-success' : syncState === 'syncing' ? 'otv-badge-warning' : 'otv-badge-danger'}`}
          title={project.rootDir}
        >
          ● {syncState === 'synced' ? t.workspace.synced : t.workspace.syncing}
        </span>

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className={`otv-badge ${activeJobs.length > 0 ? 'otv-badge-accent' : ''}`}
            style={{ cursor: 'pointer', height: 28, padding: '0 10px' }}
            onClick={() => setShowJobsMenu((v) => !v)}
          >
            <Activity size={12} />
            <span>
              {activeJobs.length > 0
                ? `${activeJobs.length} ${t.workspace.runningJobs}`
                : locale === 'zh-CN'
                  ? '任务队列'
                  : 'Jobs'}
            </span>
          </button>

          {showJobsMenu && (
            <div
              className="otv-popover"
              style={{
                position: 'absolute',
                top: 36,
                right: 0,
                width: 300,
                maxHeight: 280,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 12, padding: '2px 4px' }}>
                {locale === 'zh-CN' ? '近期任务队列' : 'Recent Jobs'}
              </div>
              {jobs.length === 0 ? (
                <div className="otv-subtle" style={{ padding: '8px 4px', fontSize: 12 }}>
                  {t.app.empty}
                </div>
              ) : (
                jobs.slice(0, 8).map((j) => (
                  <div
                    key={j.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 'var(--otv-radius-sm)',
                      background: 'var(--otv-surface-2)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div className="otv-form-row">
                      <span style={{ fontWeight: 600, fontSize: 12 }}>{j.kind.toUpperCase()}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span className="otv-badge">{j.status} · {j.progress}%</span>
                        {(j.status === 'running' || j.status === 'queued') && (
                          <button
                            type="button"
                            className="otv-icon-btn"
                            style={{ width: 22, height: 22 }}
                            onClick={() => void cancelJob(j.id)}
                            title={t.workspace.cancelJob}
                            data-testid={`cancel-job-${j.id}`}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                    {j.message && <span className="otv-muted" style={{ fontSize: 11 }}>{j.message}</span>}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className="otv-btn otv-btn-gold otv-hide-narrow"
          onClick={() => openModal('pricing')}
          data-testid="open-pricing-btn"
        >
          <Gem size={14} />
          <span>{t.workspace.openMembership}</span>
        </button>

        <button
          type="button"
          className="otv-badge otv-badge-cyan otv-hide-narrow"
          style={{ height: 28, padding: '0 10px', cursor: 'pointer' }}
          onClick={() => openModal('settings', 'models')}
        >
          <Sparkles size={12} />
          <span>{t.workspace.budgetBadge}</span>
        </button>

        <span className="otv-badge otv-hide-narrow" title="Total project spend">
          <DollarSign size={12} />
          <span>{(project.totalCostUsd ?? 0).toFixed(4)}</span>
        </span>

        {!hostChrome && agentDock === 'closed' && (
          <button
            type="button"
            className="otv-btn"
            onClick={() => setAgentDock('sidebar')}
            data-testid="reopen-agent-btn"
          >
            <Bot size={14} />
            <span>Agent</span>
          </button>
        )}

        {!hostChrome && (
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="otv-avatar"
            onClick={() => setShowAvatarMenu((v) => !v)}
            title={accountStatus?.email ?? t.app.byokMode}
          >
            {avatarInitial}
          </button>

          {showAvatarMenu && (
            <div
              className="otv-popover"
              style={{
                position: 'absolute',
                top: 36,
                right: 0,
                width: 240,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ padding: '6px 8px' }}>
                <div style={{ fontWeight: 600, fontSize: 12 }}>
                  {accountStatus?.signedIn
                    ? accountStatus.displayName || accountStatus.email
                    : t.app.byokMode}
                </div>
                <div className="otv-subtle" style={{ fontSize: 11 }}>
                  {accountStatus?.signedIn ? accountStatus.email : 'AtlasCloud / Local Keys'}
                </div>
              </div>
              <div className="otv-divider" />
              <button
                type="button"
                className="otv-nav-item"
                onClick={() => {
                  setShowAvatarMenu(false);
                  openModal('settings', 'models');
                }}
              >
                <Settings size={14} />
                <span>{t.app.settings}</span>
              </button>
              {accountStatus?.signedIn ? (
                <button
                  type="button"
                  className="otv-nav-item"
                  onClick={() => {
                    setShowAvatarMenu(false);
                    void logoutOpenDesign();
                  }}
                >
                  <LogOut size={14} />
                  <span>{t.app.signOut}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="otv-nav-item"
                  onClick={() => {
                    setShowAvatarMenu(false);
                    void loginOpenDesign();
                  }}
                >
                  <LogIn size={14} />
                  <span>{t.app.signIn}</span>
                </button>
              )}
            </div>
          )}
        </div>
        )}

        <div style={{ position: 'relative' }} className="otv-hide-narrow">
          <button
            type="button"
            className="otv-btn"
            onClick={() => {
              setTemplateName(`${project.name} 模板`);
              setTemplateDesc(project.description ?? '');
              setShowSaveTemplate((v) => !v);
            }}
            data-testid="save-template-btn"
          >
            <BookmarkPlus size={14} />
            <span>{t.workspace.saveTemplate}</span>
          </button>

          {showSaveTemplate && (
            <div
              className="otv-popover"
              style={{
                position: 'absolute',
                top: 38,
                right: 0,
                width: 260,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <strong style={{ fontSize: 12 }}>{t.workspace.saveTemplate}</strong>
              <input
                className="otv-input"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder={locale === 'zh-CN' ? '模板名称' : 'Template name'}
              />
              <input
                className="otv-input"
                value={templateDesc}
                onChange={(e) => setTemplateDesc(e.target.value)}
                placeholder={locale === 'zh-CN' ? '简短描述（可选）' : 'Short description (optional)'}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <button
                  type="button"
                  className="otv-btn"
                  onClick={() => setShowSaveTemplate(false)}
                >
                  {t.app.cancel}
                </button>
                <button
                  type="button"
                  className="otv-btn otv-btn-primary"
                  onClick={async () => {
                    if (!templateName.trim()) return;
                    await saveTemplate({
                      name: templateName.trim(),
                      description: templateDesc.trim() || undefined,
                      category: project.kind === 'comic-drama' ? 'comic-drama' : 'short-drama',
                    });
                    setShowSaveTemplate(false);
                  }}
                >
                  {t.app.save}
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="otv-btn"
          style={hostChrome ? { height: 28, padding: '0 10px', fontSize: 12 } : undefined}
          onClick={() => openModal('export')}
          data-testid="export-settings-btn"
        >
          <Download size={13} />
          <span>{hostChrome ? (locale === 'zh-CN' ? '导出' : 'Export') : t.workspace.exportSettings}</span>
        </button>

        {!hostChrome && (
          <button
            type="button"
            className="otv-btn otv-btn-primary"
            onClick={() => void handlePublishShare()}
          >
            <Share2 size={14} />
            <span>{t.workspace.publishShare}</span>
          </button>
        )}
      </div>
    </div>
  );
}
