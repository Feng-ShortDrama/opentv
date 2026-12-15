import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Bot,
  ChevronDown,
  DollarSign,
  Download,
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
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { IconButton } from 'open-design-ui/icon-button';
import { useNavigate } from 'react-router';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';
import { useDismissable } from '../../utils/useDismissable';

export function CanvasSubBar() {
  const t = useI18n();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const project = useAppStore((s) => s.getActiveProject());
  const activeCanvasId = useAppStore((s) => s.activeCanvasId);
  const viewMode = useAppStore((s) => s.viewMode);
  const syncState = useAppStore((s) => s.syncState);
  const jobs = useAppStore((s) => s.jobs);
  const agentTasks = useAppStore((s) => s.agentTasks);
  const openAgentTask = useAppStore((s) => s.openAgentTask);
  const stopAgentSession = useAppStore((s) => s.stopAgentSession);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const agentDock = useAppStore((s) => s.agentDock);
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);

  const updateProject = useAppStore((s) => s.updateProject);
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
  const [openMenu, setOpenMenu] = useState<null | 'canvas' | 'jobs' | 'avatar' | 'save-template'>(null);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');

  const canvasMenuRef = useRef<HTMLDivElement | null>(null);
  const jobsMenuRef = useRef<HTMLDivElement | null>(null);
  const avatarMenuRef = useRef<HTMLDivElement | null>(null);
  const saveTemplateRef = useRef<HTMLDivElement | null>(null);
  const closeMenu = useCallback(() => setOpenMenu(null), []);

  useDismissable(openMenu === 'canvas', closeMenu, canvasMenuRef);
  useDismissable(openMenu === 'jobs', closeMenu, jobsMenuRef);
  useDismissable(openMenu === 'avatar', closeMenu, avatarMenuRef);
  useDismissable(openMenu === 'save-template', closeMenu, saveTemplateRef);

  useEffect(() => {
    setTitleDraft(project?.name ?? '');
  }, [project?.id, project?.name]);

  if (!project) return null;

  const canvases = project.canvases ?? [];
  const activeJobs = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
  const activeAgentTasks = agentTasks.filter((t) => t.state === 'running' || t.state === 'waiting');
  const totalRunningCount = activeJobs.length + activeAgentTasks.length;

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
    <div className="otv-row2" data-testid="canvas-sub-bar">
      <div className="otv-row2-left">
        <div
          className="otv-brand-emblem"
          title="OpenTV Studio"
          style={{ padding: 0, border: 'none', background: 'transparent', color: 'var(--otv-text-1)' }}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="-16 -16 323 323"
            width={24}
            height={24}
            role="img"
            aria-label="OpenTV"
            style={{ display: 'block' }}
          >
            <path
              fillRule="evenodd"
              clipRule="evenodd"
              d="M145.5 0C225.857 0 291 65.1426 291 145.5C291 225.857 225.857 291 145.5 291H19.3581C8.64385 291 0.000681982 282.358 0.000616442 271.644C0.000417939 239.193 1.50624e-09 174.523 0 145.5C0 65.1426 65.1426 5.2069e-06 145.5 0ZM145.501 29.1004C81.2147 29.1004 29.1004 81.2147 29.1004 145.501C29.1005 209.786 81.2147 261.9 145.501 261.9C209.786 261.9 261.9 209.786 261.9 145.501C261.9 81.2147 209.786 29.1004 145.501 29.1004Z"
              fill="currentColor"
            />
            <path
              d="M116.4 92L199.6 139.5Q210 145.5 199.6 151.5L116.4 199Q106 205 106 193V98Q106 86 116.4 92Z"
              fill="currentColor"
            />
          </svg>
        </div>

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

        <span className="otv-row1-sep" aria-hidden="true" />

        <div className="otv-canvas-tabs">
          {canvases.map((c) => {
            const isActive = c.id === activeCanvasId;
            return (
              <Button
                key={c.id}
                type="button"
                variant="plain"
                className={cn('otv-canvas-tab', isActive && 'active')}
                onClick={() => void navigate(buildWorkspacePath(project.id, viewMode, c.id))}
              >
                <span>{c.name}</span>
                {typeof c.nodeCount === 'number' && (
                  <span className="otv-subtle" style={{ fontSize: 11 }}>
                    {c.nodeCount}
                  </span>
                )}
              </Button>
            );
          })}
        </div>

        <IconButton
          type="button"
          variant="ghost"
          size="lg"
          onClick={async () => {
            const created = await createCanvas(project.id);
            if (created) {
              void navigate(buildWorkspacePath(project.id, viewMode, created.id));
            }
          }}
          title={t.workspace.addCanvas}
          aria-label={t.workspace.addCanvas}
          icon={<Plus size={15} aria-hidden="true" />}
          data-testid="add-canvas-btn"
        />

        <div ref={canvasMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
          <IconButton
            type="button"
            variant="ghost"
            size="lg"
            onClick={() => setOpenMenu((m) => (m === 'canvas' ? null : 'canvas'))}
            title={locale === 'zh-CN' ? '切换画布' : 'Switch canvas'}
            aria-label={locale === 'zh-CN' ? '切换画布' : 'Switch canvas'}
            icon={<ChevronDown size={14} aria-hidden="true" />}
          />

          {openMenu === 'canvas' && (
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
                  <Button
                    type="button"
                    variant="plain"
                    className={cn('otv-nav-item', c.id === activeCanvasId && 'active')}
                    style={{ flex: 1 }}
                    onClick={() => {
                      setOpenMenu(null);
                      void navigate(buildWorkspacePath(project.id, viewMode, c.id));
                    }}
                  >
                    <span className="otv-tab-label">{c.name}</span>
                  </Button>
                  {canvases.length > 1 && (
                    <IconButton
                      type="button"
                      variant="ghost"
                      size="md"
                      onClick={async () => {
                        setOpenMenu(null);
                        const nextCid = await deleteCanvas(project.id, c.id);
                        if (c.id === activeCanvasId && nextCid) {
                          void navigate(buildWorkspacePath(project.id, viewMode, nextCid), {
                            replace: true,
                          });
                        }
                      }}
                      title={t.app.delete}
                      aria-label={t.app.delete}
                      icon={<Trash2 size={13} aria-hidden="true" />}
                    />
                  )}
                </div>
              ))}
              <div className="otv-divider" style={{ margin: '4px 0' }} />
              <Button
                type="button"
                variant="plain"
                className="otv-nav-item"
                onClick={async () => {
                  setOpenMenu(null);
                  const created = await createCanvas(project.id);
                  if (created) {
                    void navigate(buildWorkspacePath(project.id, viewMode, created.id));
                  }
                }}
              >
                <Plus size={14} aria-hidden="true" />
                <span>{t.workspace.addCanvas}</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="otv-row2-right">
        <IconButton
          type="button"
          variant="ghost"
          size="lg"
          disabled={!canUndo}
          onClick={undo}
          title={`${t.workspace.undo} (Cmd/Ctrl+Z)`}
          aria-label={t.workspace.undo}
          icon={<Undo2 size={14} aria-hidden="true" />}
          data-testid="undo-btn"
        />

        <IconButton
          type="button"
          variant="ghost"
          size="lg"
          disabled={!canRedo}
          onClick={redo}
          title={`${t.workspace.redo} (Cmd/Ctrl+Shift+Z)`}
          aria-label={t.workspace.redo}
          icon={<Redo2 size={14} aria-hidden="true" />}
          data-testid="redo-btn"
        />

        <span
          className={`otv-badge otv-hide-narrow ${syncState === 'synced' ? 'otv-badge-success' : syncState === 'syncing' ? 'otv-badge-warning' : 'otv-badge-danger'}`}
          title={project.rootDir}
        >
          ● {syncState === 'synced' ? t.workspace.synced : t.workspace.syncing}
        </span>

        <div ref={jobsMenuRef} style={{ position: 'relative' }}>
          <Button
            type="button"
            variant="plain"
            className={cn('otv-badge', totalRunningCount > 0 && 'otv-badge-accent')}
            style={{ cursor: 'pointer', height: 28, padding: '0 10px' }}
            onClick={() => setOpenMenu((m) => (m === 'jobs' ? null : 'jobs'))}
          >
            <Activity size={12} aria-hidden="true" />
            <span>
              {totalRunningCount > 0
                ? `${totalRunningCount} ${t.workspace.runningJobs}`
                : locale === 'zh-CN'
                  ? '任务队列'
                  : 'Jobs'}
            </span>
          </Button>

          {openMenu === 'jobs' && (
            <div
              className="otv-popover"
              style={{
                position: 'absolute',
                top: 36,
                right: 0,
                width: 320,
                maxHeight: 340,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              {agentTasks.length > 0 && (
                <>
                  <div style={{ fontWeight: 600, fontSize: 12, padding: '2px 4px' }}>
                    {locale === 'zh-CN' ? 'Agent 任务' : 'Agent Tasks'}
                  </div>
                  {agentTasks.slice(0, 5).map((task) => (
                    <div
                      key={`${task.projectId}:${task.id}`}
                      style={{
                        padding: '7px 9px',
                        borderRadius: 'var(--otv-radius-sm)',
                        background: 'var(--otv-surface-2)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <button
                        type="button"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          border: 0,
                          background: 'transparent',
                          color: 'inherit',
                          textAlign: 'left',
                          padding: 0,
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                        }}
                        onClick={() => {
                          setOpenMenu(null);
                          void openAgentTask(task.projectId, task.id);
                        }}
                      >
                        <span
                          style={{
                            fontWeight: 600,
                            fontSize: 12,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {task.title}
                        </span>
                        <span className="otv-muted" style={{ fontSize: 11 }}>
                          {task.projectName ? `${task.projectName} · ` : ''}
                          {task.agentId} · {task.state}
                        </span>
                      </button>
                      {task.state === 'running' && (
                        <button
                          type="button"
                          className="otv-icon-btn"
                          style={{ width: 22, height: 22, flexShrink: 0 }}
                          onClick={() => void stopAgentSession(task.projectId, task.id)}
                          title={locale === 'zh-CN' ? '停止 Agent 任务' : 'Stop Agent task'}
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}

              <div style={{ fontWeight: 600, fontSize: 12, padding: '2px 4px' }}>
                {locale === 'zh-CN' ? '生成与渲染队列' : 'Render Jobs'}
              </div>
              {jobs.length === 0 ? (
                <div className="otv-subtle" style={{ padding: '6px 4px', fontSize: 12 }}>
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
                          <IconButton
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void cancelJob(j.id)}
                            title={t.workspace.cancelJob}
                            aria-label={t.workspace.cancelJob}
                            icon={<X size={12} aria-hidden="true" />}
                            data-testid={`cancel-job-${j.id}`}
                          />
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

        <Button
          type="button"
          variant="secondary"
          size="lg"
          className="otv-btn-gold otv-hide-narrow"
          icon={<Gem size={14} aria-hidden="true" />}
          onClick={() => openModal('pricing')}
          data-testid="open-pricing-btn"
        >
          <span>{t.workspace.openMembership}</span>
        </Button>

        <Button
          type="button"
          variant="plain"
          className="otv-badge otv-badge-cyan otv-hide-narrow"
          style={{ height: 28, padding: '0 10px', cursor: 'pointer' }}
          onClick={() => openModal('settings', 'models')}
        >
          <Sparkles size={12} aria-hidden="true" />
          <span>{t.workspace.budgetBadge}</span>
        </Button>

        <span className="otv-badge otv-hide-narrow" title="Total project spend">
          <DollarSign size={12} aria-hidden="true" />
          <span>{(project.totalCostUsd ?? 0).toFixed(4)}</span>
        </span>

        {agentDock === 'closed' && (
          <Button
            type="button"
            variant="secondary"
            size="lg"
            icon={<Bot size={14} aria-hidden="true" />}
            onClick={() => setAgentDock('sidebar')}
            data-testid="reopen-agent-btn"
          >
            <span>Agent</span>
          </Button>
        )}

        <div ref={avatarMenuRef} style={{ position: 'relative' }}>
          <Button
            type="button"
            variant="plain"
            className="otv-avatar"
            onClick={() => setOpenMenu((m) => (m === 'avatar' ? null : 'avatar'))}
            title={accountStatus?.email ?? t.app.byokMode}
            aria-label={accountStatus?.email ?? t.app.byokMode}
          >
            {avatarInitial}
          </Button>

          {openMenu === 'avatar' && (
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
              <Button
                type="button"
                variant="plain"
                className="otv-nav-item"
                onClick={() => {
                  setOpenMenu(null);
                  openModal('settings', 'models');
                }}
              >
                <Settings size={14} aria-hidden="true" />
                <span>{t.app.settings}</span>
              </Button>
              {accountStatus?.signedIn ? (
                <Button
                  type="button"
                  variant="plain"
                  className="otv-nav-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void logoutOpenDesign();
                  }}
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span>{t.app.signOut}</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="plain"
                  className="otv-nav-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void loginOpenDesign();
                  }}
                >
                  <LogIn size={14} aria-hidden="true" />
                  <span>{t.app.signIn}</span>
                </Button>
              )}
            </div>
          )}
        </div>

        <div ref={saveTemplateRef} style={{ position: 'relative' }} className="otv-hide-narrow">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            icon={<BookmarkPlus size={14} aria-hidden="true" />}
            onClick={() => {
              setTemplateName(`${project.name} 模板`);
              setTemplateDesc(project.description ?? '');
              setOpenMenu((m) => (m === 'save-template' ? null : 'save-template'));
            }}
            data-testid="save-template-btn"
          >
            <span>{t.workspace.saveTemplate}</span>
          </Button>

          {openMenu === 'save-template' && (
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
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  onClick={() => setOpenMenu(null)}
                >
                  {t.app.cancel}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  className="otv-btn-primary"
                  onClick={async () => {
                    if (!templateName.trim()) return;
                    await saveTemplate({
                      name: templateName.trim(),
                      description: templateDesc.trim() || undefined,
                      category: project.kind === 'comic-drama' ? 'comic-drama' : 'short-drama',
                    });
                    setOpenMenu(null);
                  }}
                >
                  {t.app.save}
                </Button>
              </div>
            </div>
          )}
        </div>

        <Button
          type="button"
          variant="secondary"
          size="lg"
          icon={<Download size={14} aria-hidden="true" />}
          onClick={() => openModal('export')}
          data-testid="export-settings-btn"
        >
          <span>{t.workspace.exportSettings}</span>
        </Button>

        <Button
          type="button"
          variant="primary"
          size="lg"
          icon={<Share2 size={14} aria-hidden="true" />}
          onClick={() => void handlePublishShare()}
        >
          <span>{t.workspace.publishShare}</span>
        </Button>
      </div>
    </div>
  );
}
