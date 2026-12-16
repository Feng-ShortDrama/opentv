import { videoOrders } from '../../i18n/video-orders';
import { ConfirmBillingWorkspace } from '../common/ConfirmBillingWorkspace';
import { PortalContainer } from '../../productRoot';
import { use, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Bot,
  Building2,
  ChevronDown,
  DollarSign,
  Download,
  Gem,
  LogIn,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  Undo2,
  Wallet,
  X,
} from 'lucide-react';
import { Avatar } from 'open-design-ui/avatar';
import { Badge } from 'open-design-ui/badge';
import { Button } from 'open-design-ui/button';
import { cn } from 'open-design-ui/cn';
import { Divider } from 'open-design-ui/divider';
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger,
} from 'open-design-ui/dropdown';
import { IconButton } from 'open-design-ui/icon-button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from 'open-design-ui/popover';
import { useLocation, useNavigate } from 'react-router';
import { buildWorkspacePath, parseWorkspacePath } from '../../router/paths';
import { flushCanvasSaves } from '../../store/canvasSaves';
import { confirmCanvasLeave, showAccountAction, showPricing, useAppStore, useCanvasSaveStatus } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { trackUiClick } from '../../tracking/tracert';
import { useElementViewed } from '../../tracking/useElementViewed';
import '../../styles/loading.css';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { HostedBillingSummary } from '../common/HostedBillingSummary';
import { OpenTvMark } from '../common/OpenTvMark';
import { SelectDropdown } from '../common/SelectDropdown';
import {
  formatCompactUsd,
  formatPlanTierLabel,
  formatUsd,
  formatWorkspaceOptionLabel,
  formatWorkspaceScope,
} from '../../utils/accountBilling';
import { RenameCanvasDialog } from './RenameCanvasDialog';
import './canvas-subbar.css';

interface PendingCanvasDelete {
  projectId: string;
  canvasId: string;
  name: string;
  positionIndex: number;
  nodeCount: number;
  isActive: boolean;
  hasDuplicateName: boolean;
}

// Keep aligned 1-to-1 with @container canvas-subbar breakpoints in canvas-subbar.css.
const SUBBAR_BP = {
  LABELS_MD: 1320,
  OVERFLOW_SECONDARY: 1220,
  COMPACT_CHROME: 960,
  COMPACT_ACTIONS: 820,
  ICON_PRIMARY: 680,
  COLLAPSE_UTILITIES: 580,
  ULTRA_NARROW: 460,
} as const;

export function CanvasSubBar({ hostChrome = false }: { hostChrome?: boolean }) {
  const t = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const projects = useAppStore((s) => s.projects);
  const project = useAppStore((s) => s.getActiveProject());
  const activeProjectId = project?.id;
  const createProject = useAppStore((s) => s.createProject);
  const activeCanvasId = useAppStore((s) => s.activeCanvasId);
  const loadedCanvases = useAppStore((s) => s.canvases);
  const viewMode = useAppStore((s) => s.viewMode);
  const saveStatus = useCanvasSaveStatus();
  const flushCanvasSaves = useAppStore(s => s.canvasSaves.flushAll);
  const projectSync = useAppStore((s) => s.syncState);
  const syncState = saveStatus === 'synced' ? projectSync : saveStatus;
  const saveFailed = locale === 'zh-CN' ? '保存失败' : 'Save failed';
  const allJobs = useAppStore((s) => s.jobs);
  const agentTasks = useAppStore((s) => s.agentTasks);
  const openAgentTask = useAppStore((s) => s.openAgentTask);
  const stopAgentSession = useAppStore((s) => s.stopAgentSession);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const accountAction = useAppStore(showAccountAction);
  const agentDock = useAppStore((s) => s.agentDock);
  const waitingSession = useAppStore(s => agentDock === 'closed' && project && activeCanvasId
    ? s.sessions[project.id]?.find(session => session.canvasId === activeCanvasId && session.approvals?.length)?.id
    : undefined);
  const reopenLabel = waitingSession
    ? locale === 'zh-CN' ? '等待确认' : 'Awaiting approval'
    : locale === 'zh-CN' ? '打开 Agent 导演助手' : 'Open Super Agent';
  const canUndo = useAppStore((s) => s.canUndo);
  const canRedo = useAppStore((s) => s.canRedo);

  const updateProject = useAppStore((s) => s.updateProject);
  const createCanvas = useAppStore((s) => s.createCanvas);
  const deleteCanvas = useAppStore((s) => s.deleteCanvas);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const cancelJob = useAppStore((s) => s.cancelJob);
  const recoverVideoOrder = useAppStore(s => s.recoverVideoOrder);
  const [recovering, setRecovering] = useState<string>();
  const saveTemplate = useAppStore((s) => s.saveTemplate);
  const setAgentDock = useAppStore((s) => s.setAgentDock);
  const openModal = useAppStore((s) => s.openModal);
  const pricing = useAppStore(showPricing);
  const standalone = useAppStore(s => s.standalone);
  const hostBalance = useAppStore(s => !s.standalone && s.billing.available ? s.billing.balance : null);
  const refreshAccount = useAppStore((s) => s.refreshAccount);
  const selectOpenDesignWorkspace = useAppStore((s) => s.selectOpenDesignWorkspace);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
  const logoutOpenDesign = useAppStore((s) => s.logoutOpenDesign);
  const pushToast = useAppStore((s) => s.pushToast);
  const portalContainer = use(PortalContainer);

  const [titleDraft, setTitleDraft] = useState(project?.name ?? '');
  const [canvasMenuOpen, setCanvasMenuOpen] = useState(false);
  const [jobsMenuOpen, setJobsMenuOpen] = useState(false);
  const [billingMenuOpen, setBillingMenuOpen] = useState(false);
  const [billingBusy, setBillingBusy] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [moreMenuWidth, setMoreMenuWidth] = useState(1440);
  const [overflowAnchor, setOverflowAnchor] = useState<'jobs' | 'billing' | 'template' | null>(null);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');
  const [row2El, setRow2El] = useState<HTMLDivElement | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ projectId: string; id: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingCanvasDelete | null>(null);
  const [deletingCanvas, setDeletingCanvas] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deletingRef = useRef(false);
  const switcherBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setTitleDraft(project?.name ?? '');
  }, [project?.id, project?.name]);

  useEffect(() => {
    if (!pendingDelete || deletingCanvas) return;
    const targetStillExists = Boolean(
      project &&
        project.id === pendingDelete.projectId &&
        (project.canvases ?? []).some((c) => c.id === pendingDelete.canvasId),
    );
    if (!targetStillExists) {
      setPendingDelete(null);
      setDeleteError(null);
    }
  }, [pendingDelete, deletingCanvas, project]);

  useElementViewed(
    Boolean(project && jobsMenuOpen),
    project && jobsMenuOpen ? `canvas_header:jobs:${project.id}` : null,
    'canvas_header',
    'jobs_popover',
    activeProjectId ? { work_id: activeProjectId } : undefined,
  );
  useElementViewed(
    Boolean(project && billingMenuOpen),
    project && billingMenuOpen ? `canvas_header:billing:${project.id}` : null,
    'canvas_header',
    'billing_popover',
    activeProjectId ? { work_id: activeProjectId } : undefined,
  );
  useElementViewed(
    Boolean(project && saveTemplateOpen),
    project && saveTemplateOpen ? `canvas_header:save_template:${project.id}` : null,
    'canvas_header',
    'save_template_popover',
    activeProjectId ? { work_id: activeProjectId } : undefined,
  );

  if (!project) return null;

  const canvases = project.canvases ?? [];
  const jobs = allJobs.filter(job => job.projectId === project.id);
  const currentViewMode = parseWorkspacePath(location.pathname)?.viewMode ?? viewMode;
  const canvasNameCounts = new Map<string, number>();
  for (const c of canvases) {
    canvasNameCounts.set(c.name, (canvasNameCounts.get(c.name) ?? 0) + 1);
  }
  const cd = t.modals.canvasDelete;

  const handleCancelDelete = () => {
    if (deletingRef.current) return;
    setPendingDelete(null);
    setDeleteError(null);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deletingRef.current) return;
    deletingRef.current = true;
    setDeletingCanvas(true);
    setDeleteError(null);
    const target = pendingDelete;
    try {
      const result = await deleteCanvas(target.projectId, target.canvasId, {
        silentError: true,
      });
      if (result.cancelled) {
        setPendingDelete(null);
        return;
      }
      if (!result.ok) {
        setDeleteError(result.error || cd.deleteErrorFallback);
        return;
      }
      trackUiClick('canvas_header', 'delete_canvas', { work_id: target.projectId });
      setPendingDelete(null);
      setDeleteError(null);
      if (target.canvasId === activeCanvasId && result.activeCanvasId) {
        void navigate(buildWorkspacePath(target.projectId, currentViewMode, result.activeCanvasId), {
          replace: true,
        });
      }
    } finally {
      deletingRef.current = false;
      setDeletingCanvas(false);
    }
  };
  const activeJobs = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
  const activeAgentTasks = agentTasks.filter((t) => t.state === 'running' || t.state === 'waiting');
  const videoCopy = videoOrders[locale];
  const recoverable = project.videoOrders?.filter(o => o.canvasId === activeCanvasId && (o.status === 'pending' || o.status === 'succeeded')
    && !activeJobs.some(job => job.id === o.id)) ?? [];
  const totalRunningCount = activeJobs.length + activeAgentTasks.length;

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== project.name) {
      trackUiClick('canvas_header', 'rename_project', { work_id: project.id });
      void updateProject(project.id, { name: trimmed });
    } else {
      setTitleDraft(project.name);
    }
  };

  const isZh = locale === 'zh-CN';
  const avatarInitial = accountStatus?.signedIn
    ? (accountStatus.displayName || accountStatus.email || 'O').slice(0, 1).toUpperCase()
    : 'L';
  const syncLabel = syncState === 'error' ? t.workspace.syncFailed
    : syncState === 'syncing' ? t.workspace.syncing : t.workspace.synced;
  const jobsLabel = isZh ? '任务队列' : 'Jobs';
  const jobsTitle = totalRunningCount ? `${jobsLabel} (${totalRunningCount})` : jobsLabel;
  const scope = formatWorkspaceScope(accountStatus, isZh);
  const planLabel = formatPlanTierLabel(accountStatus?.plan ?? accountStatus?.billing?.planTier, isZh);
  const cloudBilling = standalone ? accountStatus?.billing : undefined;
  const workspaces = accountStatus?.workspaces ?? [];
  const activeWorkspaceId =
    accountStatus?.workspaceId ??
    accountStatus?.activeWorkspace?.workspaceId ??
    workspaces[0]?.workspaceId ??
    '';
  const projectSpendUsd = project.totalCostUsd ?? 0;
  const avatarTitle = accountStatus?.signedIn
    ? !standalone ? accountStatus.email ?? accountStatus.displayName ?? t.app.signedIn
    : `${accountStatus.email ?? accountStatus.displayName ?? 'OpenDesign'} · ${scope.displayName}${cloudBilling ? ` (${formatUsd(cloudBilling.balanceUsd)})` : ''}`
    : t.app.byokMode;
  const anyPopoverOpen = canvasMenuOpen || jobsMenuOpen || billingMenuOpen || saveTemplateOpen;

  const showSyncInMore = moreMenuWidth <= SUBBAR_BP.COMPACT_ACTIONS && saveStatus !== 'error';
  const showUndoRedoInMore = moreMenuWidth <= SUBBAR_BP.COLLAPSE_UTILITIES;
  const showJobsInMore = moreMenuWidth <= SUBBAR_BP.ULTRA_NARROW && totalRunningCount === 0;
  const showModelsInMore = moreMenuWidth <= SUBBAR_BP.COMPACT_CHROME;
  const showBillingInMore = moreMenuWidth <= SUBBAR_BP.OVERFLOW_SECONDARY;
  const showSaveTemplateInMore = moreMenuWidth <= SUBBAR_BP.OVERFLOW_SECONDARY;
  const showShareInMore = !hostChrome && moreMenuWidth <= SUBBAR_BP.COLLAPSE_UTILITIES;
  const showSignInInMore = !hostChrome && !accountStatus?.signedIn && moreMenuWidth <= SUBBAR_BP.COLLAPSE_UTILITIES;

  const hasWorkspaceMoreItems =
    showJobsInMore || showModelsInMore || showBillingInMore || showSaveTemplateInMore || showShareInMore;

  const billingSummaryLabel = accountStatus?.signedIn && cloudBilling
    ? isZh
      ? `云端余额 · ${formatCompactUsd(cloudBilling.balanceUsd)}`
      : `Balance · ${formatCompactUsd(cloudBilling.balanceUsd)}`
    : isZh
      ? `项目估算 · $${projectSpendUsd.toFixed(4)}`
      : `Est. spend · $${projectSpendUsd.toFixed(4)}`;

  return (
    <div
      ref={setRow2El}
      className="otv-row2"
      data-testid="canvas-sub-bar"
      data-host-chrome={hostChrome ? 'true' : undefined}
      data-popover-open={anyPopoverOpen ? 'true' : undefined}
    >
      <div className="otv-row2-inner">
      <div className="otv-row2-left">
        {!hostChrome && (
        <div
          className="otv-brand-emblem"
          title="OpenTV Studio"
          style={{ padding: 0, border: 'none', background: 'transparent', color: 'var(--otv-text-1)' }}
        >
          <OpenTvMark size={24} decorative={false} title="OpenTV" style={{ display: 'block' }} />
        </div>
        )}

        {hostChrome ? (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--od-space-4)' }}>
            <SelectDropdown
              size="xs"
              variant="ghost"
              style={{ maxWidth: 180 }}
              menuStyle={{ maxWidth: 260 }}
              value={project.id}
              ariaLabel={locale === 'zh-CN' ? '切换项目' : 'Switch project'}
              onValueChange={(nextId) => {
                trackUiClick('project_tab_bar', 'switch_project_tab', {
                  work_id: nextId,
                  trigger: 'host_select',
                });
                void navigate(buildWorkspacePath(nextId, viewMode));
              }}
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
            />
            <IconButton
              type="button"
              variant="ghost"
              size="xs"
              title={locale === 'zh-CN' ? '新建项目' : 'New project'}
              aria-label={locale === 'zh-CN' ? '新建项目' : 'New project'}
              icon={<Plus size={13} aria-hidden="true" />}
              onClick={async () => {
                if (!await confirmCanvasLeave()) return;
                trackUiClick('project_create', 'create_blank', { trigger: 'host_subbar' });
                const created = await createProject({
                  name: locale === 'zh-CN' ? `短剧画布 ${projects.length + 1}` : `Drama Canvas ${projects.length + 1}`,
                  kind: 'short-drama',
                  aspectRatio: '9:16',
                });
                if (created) {
                  void navigate(buildWorkspacePath(created.id, viewMode, created.activeCanvasId));
                }
              }}
            />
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

        <Divider orientation="vertical" style={{ height: 14, margin: '0 var(--od-space-2)' }} />

        <div className="otv-canvas-tabs">
          {canvases.map((c) => {
            const isActive = c.id === activeCanvasId;
            const liveDoc = loadedCanvases[`${project.id}:${c.id}`];
            const displayNodeCount = liveDoc ? liveDoc.nodes.length : c.nodeCount;
            return (
              <Button
                key={c.id}
                type="button"
                variant="plain"
                className={cn('otv-canvas-tab', isActive && 'active')}
                onClick={() => {
                  if (!isActive) {
                    trackUiClick('canvas_header', 'switch_canvas', {
                      work_id: project.id,
                      trigger: 'tab',
                    });
                  }
                  void navigate(buildWorkspacePath(project.id, viewMode, c.id));
                }}
              >
                <span>{c.name}</span>
                {typeof displayNodeCount === 'number' && (
                  <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
                    {displayNodeCount}
                  </span>
                )}
              </Button>
            );
          })}
        </div>

        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          className="otv-subbar-add-canvas-btn"
          onClick={async () => {
            trackUiClick('canvas_header', 'create_canvas', {
              work_id: project.id,
              trigger: 'header_plus',
            });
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

        <Popover
          open={canvasMenuOpen}
          onOpenChange={(nextOpen) => {
            if (nextOpen) {
              trackUiClick('canvas_header', 'open_canvas_switcher', { work_id: project.id });
            }
            setCanvasMenuOpen(nextOpen);
          }}
        >
          <PopoverTrigger
            render={
              <IconButton
                ref={switcherBtnRef}
                type="button"
                variant="ghost"
                size="sm"
                title={locale === 'zh-CN' ? '切换画布' : 'Switch canvas'}
                aria-label={locale === 'zh-CN' ? '切换画布' : 'Switch canvas'}
                icon={<ChevronDown size={14} aria-hidden="true" />}
                data-testid="canvas-switcher-btn"
              />
            }
          />
          <PopoverContent
            placement="bottom-start"
            arrow={false}
            sideOffset={6}
            container={row2El}
            positionerClassName="otv-od-positioner"
            className="otv-popover otv-canvas-switcher-popover"
            data-testid="canvas-switcher-popover"
          >
            {canvases.map((c, idx) => {
              const isActive = c.id === activeCanvasId;
              const liveDoc = loadedCanvases[`${project.id}:${c.id}`];
              const displayNodeCount = liveDoc ? liveDoc.nodes.length : (c.nodeCount ?? 0);
              const hasDuplicateName = (canvasNameCounts.get(c.name) ?? 0) > 1;
              const positionIndex = idx + 1;
              const deleteAria = hasDuplicateName
                ? cd.deleteButtonDuplicateAria
                    .replace('{n}', String(positionIndex))
                    .replace('{name}', c.name)
                : cd.deleteButtonAria.replace('{name}', c.name);
              return (
                <div key={c.id} className="otv-form-row otv-canvas-switcher-row">
                  <Button
                    type="button"
                    variant="plain"
                    className={cn('otv-nav-item otv-canvas-switcher-item', isActive && 'active')}
                    data-testid={`canvas-menu-item-${c.id}`}
                    onClick={() => {
                      setCanvasMenuOpen(false);
                      if (!isActive) {
                        trackUiClick('canvas_header', 'switch_canvas', {
                          work_id: project.id,
                          trigger: 'switcher_menu',
                        });
                      }
                      void navigate(buildWorkspacePath(project.id, viewMode, c.id));
                    }}
                  >
                    <span className="otv-canvas-switcher-name-group">
                      <span className="otv-tab-label">{c.name}</span>
                      {hasDuplicateName && (
                        <span className="otv-canvas-switcher-ordinal">#{positionIndex}</span>
                      )}
                    </span>
                    <span className="otv-canvas-switcher-meta">
                      {isActive && (
                        <span className="otv-canvas-switcher-active-pill">
                          {cd.activeRowBadge}
                        </span>
                      )}
                      <span className="otv-canvas-switcher-count">{displayNodeCount}</span>
                    </span>
                  </Button>
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    title={locale === 'zh-CN' ? '重命名画布' : 'Rename canvas'}
                    aria-label={locale === 'zh-CN' ? `重命名画布 ${positionIndex} · ${c.name}` : `Rename canvas ${positionIndex} · ${c.name}`}
                    data-testid={`rename-canvas-btn-${c.id}`}
                    icon={<Pencil size={13} aria-hidden="true" />}
                    onClick={() => {
                      setCanvasMenuOpen(false);
                      setRenameTarget({ projectId: project.id, id: c.id });
                    }}
                  />
                  {canvases.length > 1 && (
                    <IconButton
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setCanvasMenuOpen(false);
                        setDeleteError(null);
                        setPendingDelete({
                          projectId: project.id,
                          canvasId: c.id,
                          name: c.name,
                          positionIndex,
                          nodeCount: displayNodeCount,
                          isActive,
                          hasDuplicateName,
                        });
                      }}
                      title={deleteAria}
                      aria-label={deleteAria}
                      data-testid={`delete-canvas-btn-${c.id}`}
                      icon={<Trash2 size={13} aria-hidden="true" />}
                    />
                  )}
                </div>
              );
            })}
            <Divider hairline="subtle" className="my-1" />
            <Button
              type="button"
              variant="plain"
              className="otv-nav-item"
              onClick={async () => {
                setCanvasMenuOpen(false);
                trackUiClick('canvas_header', 'create_canvas', {
                  work_id: project.id,
                  trigger: 'switcher_menu',
                });
                const created = await createCanvas(project.id);
                if (created) {
                  void navigate(buildWorkspacePath(project.id, viewMode, created.id));
                }
              }}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{t.workspace.addCanvas}</span>
            </Button>
          </PopoverContent>
        </Popover>
      </div>

      <div className="otv-row2-right">
        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          className="otv-subbar-undo-btn"
          disabled={!canUndo}
          onClick={() => {
            trackUiClick('canvas_header', 'undo', { work_id: project.id });
            undo();
          }}
          title={`${t.workspace.undo} (Cmd/Ctrl+Z)`}
          aria-label={t.workspace.undo}
          icon={<Undo2 size={14} aria-hidden="true" />}
          data-testid="undo-btn"
        />

        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          className="otv-subbar-redo-btn"
          disabled={!canRedo}
          onClick={() => {
            trackUiClick('canvas_header', 'redo', { work_id: project.id });
            redo();
          }}
          title={`${t.workspace.redo} (Cmd/Ctrl+Shift+Z)`}
          aria-label={t.workspace.redo}
          icon={<Redo2 size={14} aria-hidden="true" />}
          data-testid="redo-btn"
        />

        {saveStatus === 'error' ? (
          <Button
            type="button"
            variant="plain"
            className="otv-badge otv-badge-danger otv-subbar-sync-error-btn"
            data-testid="retry-canvas-save"
            onClick={() => {
              trackUiClick('canvas_header', 'retry_sync', { work_id: project.id });
              void flushCanvasSaves();
            }}
          >
            {saveFailed} · {locale === 'zh-CN' ? '重试' : 'Retry'}
          </Button>
        ) : (
          <span
            className={`otv-badge otv-subbar-sync-pill ${syncState === 'synced' ? 'otv-badge-success' : syncState === 'syncing' ? 'otv-badge-warning' : 'otv-badge-danger'}`}
            role="status"
            aria-label={syncLabel}
            data-icon-tooltip={syncLabel}
            title={project.rootDir}
          >
            <Badge
              dot
              size="sm"
              variant={syncState === 'synced' ? 'success' : syncState === 'syncing' ? 'warning' : 'danger'}
            />
            <span className="otv-hide-label-md">{syncLabel}</span>
          </span>
        )}

        <Popover
          open={jobsMenuOpen}
          onOpenChange={(nextOpen) => {
            if (nextOpen) {
              trackUiClick('canvas_header', 'open_jobs', { work_id: project.id });
            }
            setJobsMenuOpen(nextOpen);
            if (!nextOpen && overflowAnchor === 'jobs') {
              setOverflowAnchor(null);
            }
          }}
        >
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="plain"
                className={cn(
                  'otv-badge otv-subbar-jobs-pill',
                  totalRunningCount === 0 && 'otv-subbar-jobs-idle',
                  totalRunningCount > 0 && 'otv-badge-accent otv-subbar-jobs-running',
                )}
                title={jobsTitle}
                aria-label={jobsTitle}
              >
                <Activity size={12} aria-hidden="true" />
                <span className="otv-hide-label-md">
                  {totalRunningCount > 0 ? t.workspace.runningJobs : jobsLabel}
                </span>
                {totalRunningCount > 0 && (
                  <Badge count={totalRunningCount} variant="brand" size="sm" />
                )}
              </Button>
            }
          />
          <PopoverContent
            placement="bottom-end"
            arrow={false}
            sideOffset={6}
            anchor={overflowAnchor === 'jobs' ? moreBtnRef : undefined}
            container={row2El}
            positionerClassName="otv-od-positioner"
            className="otv-popover"
            style={{
              width: 'min(320px, calc(100vw - 24px))',
              maxHeight: 340,
              overflowY: 'auto',
              padding: 'var(--od-space-10)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--od-space-6)',
            }}
          >
            {agentTasks.length > 0 && (
              <>
                <PopoverTitle style={{ fontSize: 'var(--od-text-sm)' }}>
                  {locale === 'zh-CN' ? 'Agent 任务' : 'Agent Tasks'}
                </PopoverTitle>
                {agentTasks.slice(0, 5).map((task) => (
                  <div
                    key={`${task.projectId}:${task.id}`}
                    style={{
                      padding: 'var(--od-space-8) var(--od-space-10)',
                      borderRadius: 'var(--otv-radius-sm)',
                      background: 'var(--otv-surface-2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 'var(--od-space-6)',
                    }}
                  >
                    <Button
                      type="button"
                      variant="plain"
                      style={{
                        flex: 1,
                        minWidth: 0,
                        textAlign: 'left',
                        padding: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 'var(--od-space-2)',
                      }}
                      onClick={() => {
                        setJobsMenuOpen(false);
                        void openAgentTask(task.projectId, task.id);
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: 'var(--od-text-sm)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: '100%',
                        }}
                      >
                        {task.title}
                      </span>
                      <span className="otv-muted" style={{ fontSize: 'var(--od-text-xs)' }}>
                        {task.projectName ? `${task.projectName} · ` : ''}
                        {task.agentId} · {task.state}
                      </span>
                    </Button>
                    {task.state === 'running' && (
                      <IconButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void stopAgentSession(task.projectId, task.id)}
                        title={locale === 'zh-CN' ? '停止 Agent 任务' : 'Stop Agent task'}
                        aria-label={locale === 'zh-CN' ? '停止 Agent 任务' : 'Stop Agent task'}
                        icon={<X size={12} aria-hidden="true" />}
                      />
                    )}
                  </div>
                ))}
              </>
            )}

            <PopoverTitle style={{ fontSize: 'var(--od-text-sm)' }}>
              {locale === 'zh-CN' ? '生成与渲染队列' : 'Render Jobs'}
            </PopoverTitle>
            {recoverable.map(order => (
              <div key={order.id} style={{ overflowWrap: 'anywhere', fontSize: 'var(--od-text-sm)' }}>
                <div>{order.workspaceId || videoCopy.original} · {order.taskId}</div>
                <div>
                  {order.status === 'pending' ? videoCopy.pending : videoCopy.ready}
                  {order.actualCostUsd !== undefined && ` · $${order.actualCostUsd}`}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-testid="recover-video-order"
                  disabled={!!recovering}
                  onClick={async () => {
                    setRecovering(order.id);
                    try { await recoverVideoOrder(order.id); } finally { setRecovering(undefined); }
                  }}
                >
                  {order.status === 'pending' ? videoCopy.query : videoCopy.recover}
                </Button>
              </div>
            ))}
            {jobs.length === 0 && !recoverable.length ? (
              <div
                className="otv-subtle"
                style={{ padding: 'var(--od-space-6) var(--od-space-2)', fontSize: 'var(--od-text-sm)' }}
              >
                {t.app.empty}
              </div>
            ) : (
              jobs.slice(0, 8).map((j) => (
                <div
                  key={j.id}
                  style={{
                    padding: 'var(--od-space-8) var(--od-space-10)',
                    borderRadius: 'var(--otv-radius-sm)',
                    background: 'var(--otv-surface-2)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--od-space-4)',
                  }}
                >
                  <div className="otv-form-row">
                    <span style={{ fontWeight: 600, fontSize: 'var(--od-text-sm)' }}>{j.kind.toUpperCase()}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-4)' }}>
                      <span className="otv-badge">{j.status} · {j.progress}%</span>
                      {j.cancellable !== false && (j.status === 'running' || j.status === 'queued') && (
                        <IconButton
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            trackUiClick('canvas_run', 'cancel_job', {
                              option_value: j.kind,
                              ...(activeProjectId ? { work_id: activeProjectId } : {}),
                            });
                            void cancelJob(j.id);
                          }}
                          title={t.workspace.cancelJob}
                          aria-label={t.workspace.cancelJob}
                          icon={<X size={12} aria-hidden="true" />}
                          data-testid={`cancel-job-${j.id}`}
                        />
                      )}
                    </div>
                  </div>
                  {j.videoDispatch?.status === 'submitting' && (
                    <span className="otv-muted">{j.videoDispatch.workspaceId || videoCopy.original} · {videoCopy.cancelRisk}</span>
                  )}
                  {j.videoTask && (
                    <span style={{ fontSize: 'var(--od-text-xs)', overflowWrap: 'anywhere' }}>
                      {j.videoTask.workspaceId || videoCopy.original} · {j.videoTask.taskId}
                      {j.videoTask.actualCostUsd !== undefined && ` · $${j.videoTask.actualCostUsd}`}
                      {j.videoTask.status === 'pending' && !j.finishedAt && ` · ${videoCopy.cancelRisk}`}
                    </span>
                  )}
                  {j.message && (
                    <span className="otv-muted" style={{ fontSize: 'var(--od-text-xs)' }}>
                      {j.videoDispatch?.status === 'stopped'
                        ? videoCopy.stoppedDuringSubmit(j.videoDispatch.workspaceId || videoCopy.original)
                        : j.videoTask && j.status === 'cancelled' ? videoCopy.stopped : j.message}
                    </span>
                  )}
                </div>
              ))
            )}
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="plain"
          className="otv-badge otv-badge-cyan otv-subbar-icon-pill otv-subbar-models-pill"
          onClick={() => {
            trackUiClick('canvas_header', 'open_budget_models', { work_id: project.id });
            openModal('settings', 'models');
          }}
          title={t.settings.modelManager}
          aria-label={t.settings.modelManager}
        >
          <Sparkles size={12} aria-hidden="true" />
          <span className="otv-hide-label-md">{t.workspace.budgetBadge}</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="otv-btn-gold otv-hide-compact otv-subbar-icon-pill"
          icon={<Gem size={14} aria-hidden="true" />}
          onClick={() => {
            trackUiClick('canvas_header', 'open_pricing', {
              hook_id: 'canvas_header_pricing',
              nav_target: standalone ? 'settings' : 'modal',
              work_id: project.id,
            });
            openModal(
              standalone ? 'settings' : 'pricing',
              standalone ? 'account' : undefined,
              'canvas_header_pricing',
            );
          }}
          disabled={!pricing}
          title={pricing ? t.workspace.openMembership : t.app.hostBillingUnavailable}
          aria-label={t.workspace.openMembership}
          data-testid="open-pricing-btn"
        >
          <span className="otv-hide-label-md">{t.workspace.openMembership}</span>
        </Button>

        <Popover
          open={billingMenuOpen}
          onOpenChange={(nextOpen) => {
            if (nextOpen) {
              trackUiClick('canvas_header', 'open_billing', { work_id: project.id });
            }
            setBillingMenuOpen(nextOpen);
            if (!nextOpen && overflowAnchor === 'billing') {
              setOverflowAnchor(null);
            }
          }}
        >
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="plain"
                className={cn(
                  'otv-badge otv-badge-btn otv-subbar-cost-pill',
                  accountStatus?.signedIn && scope.isTeam && 'otv-badge-accent',
                )}
                data-testid="canvas-cost-pill"
                title={
                  accountStatus?.signedIn && hostBalance
                    ? `${t.app.balance} · ${hostBalance}`
                    : accountStatus?.signedIn && cloudBilling
                    ? isZh
                      ? `OpenDesign 云端余额（${scope.kindLabel}：${scope.displayName} ${formatUsd(cloudBilling.balanceUsd)}）· 本项目预估花费 ${formatUsd(projectSpendUsd)}`
                      : `OpenDesign Cloud Balance (${scope.kindLabel}: ${scope.displayName} ${formatUsd(cloudBilling.balanceUsd)}) · Est. project spend ${formatUsd(projectSpendUsd)}`
                    : isZh
                      ? `本项目本地估算花费 ${formatUsd(projectSpendUsd)}（非云端余额）`
                      : `Estimated local project spend ${formatUsd(projectSpendUsd)} (not cloud balance)`
                }
                aria-label={
                  accountStatus?.signedIn && hostBalance
                    ? `${t.app.balance} · ${hostBalance}`
                    : accountStatus?.signedIn && cloudBilling
                    ? isZh
                      ? '查看 OpenDesign 云端余额与工作区'
                      : 'Inspect OpenDesign cloud balance and workspace'
                    : isZh
                      ? '查看本项目预估花费'
                      : 'Inspect estimated project spend'
                }
              >
                {accountStatus?.signedIn && hostBalance ? (
                  <><Wallet size={12} aria-hidden="true" /><span>{hostBalance}</span></>
                ) : accountStatus?.signedIn && cloudBilling ? (
                  <>
                    <Wallet size={12} aria-hidden="true" />
                    <span
                      style={{
                        maxWidth: 96,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {scope.isTeam ? scope.shortBadge : isZh ? '余额' : 'Bal'}
                    </span>
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatCompactUsd(cloudBilling.balanceUsd)}
                    </span>
                  </>
                ) : (
                  <>
                    <DollarSign size={12} aria-hidden="true" />
                    <span>{isZh ? '项目估算' : 'Est.'}</span>
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {projectSpendUsd.toFixed(4)}
                    </span>
                  </>
                )}
              </Button>
            }
          />
          <PopoverContent
            placement="bottom-end"
            arrow={false}
            sideOffset={6}
            anchor={overflowAnchor === 'billing' ? moreBtnRef : undefined}
            container={row2El}
            positionerClassName="otv-od-positioner"
            className="otv-popover"
            data-testid="canvas-billing-popover"
            style={{
              width: 'min(320px, calc(100vw - 24px))',
              padding: 'var(--od-space-12)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--od-space-10)',
            }}
          >
            {!standalone && accountStatus?.signedIn && (
              <HostedBillingSummary balanceTestId="canvas-popover-cloud-balance" />
            )}
            {standalone && accountStatus?.signedIn && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--od-space-8)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)', minWidth: 0 }}>
                    <PopoverTitle style={{ fontSize: 'var(--od-text-sm)' }}>
                      {isZh ? 'OpenDesign 云端余额' : 'OpenDesign Cloud Balance'}
                    </PopoverTitle>
                    {planLabel && <span className="otv-badge">{planLabel}</span>}
                  </div>
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={billingBusy}
                    data-testid="canvas-refresh-balance-btn"
                    title={isZh ? '刷新工作区与余额' : 'Refresh workspace & balance'}
                    aria-label={isZh ? '刷新工作区与余额' : 'Refresh workspace & balance'}
                    icon={<RefreshCw size={12} aria-hidden="true" />}
                    onClick={async () => {
                      trackUiClick('canvas_header', 'refresh_balance', { work_id: project.id });
                      setBillingBusy(true);
                      await refreshAccount(true);
                      setBillingBusy(false);
                    }}
                  />
                </div>

                <div
                  style={{
                    padding: 'var(--od-space-10)',
                    borderRadius: 'var(--otv-radius-sm)',
                    background: 'var(--otv-surface-2)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--od-space-6)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--od-space-8)' }}>
                    <span
                      className={scope.isTeam ? 'otv-badge otv-badge-accent' : 'otv-badge'}
                      data-testid="canvas-popover-workspace-badge"
                    >
                      <Building2 size={11} aria-hidden="true" />
                      <span>
                        {scope.isTeam
                          ? isZh
                            ? `团队 · ${scope.displayName}`
                            : `Team · ${scope.displayName}`
                          : scope.kindLabel}
                      </span>
                    </span>
                    <span
                      data-testid="canvas-popover-cloud-balance"
                      style={{
                        fontSize: 'var(--od-text-lg)',
                        fontWeight: 600,
                        fontVariantNumeric: 'tabular-nums',
                        color: 'var(--otv-text-1)',
                      }}
                    >
                      {cloudBilling ? formatUsd(cloudBilling.balanceUsd) : '—'}
                    </span>
                  </div>
                  <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
                    {accountStatus.workspaceConfirmationRequired ? <ConfirmBillingWorkspace disabled={billingBusy} /> : cloudBilling
                      ? cloudBilling.subscriptionCreditsUsd !== undefined ||
                        cloudBilling.rechargeCreditsUsd !== undefined
                        ? isZh
                          ? `套餐 ${formatUsd(cloudBilling.subscriptionCreditsUsd ?? 0)} · 非订阅/充值 ${formatUsd(cloudBilling.rechargeCreditsUsd ?? 0)}`
                          : `Plan ${formatUsd(cloudBilling.subscriptionCreditsUsd ?? 0)} · Credits ${formatUsd(cloudBilling.rechargeCreditsUsd ?? 0)}`
                        : isZh
                          ? `当前扣费归属：${scope.kindLabel}「${scope.displayName}」`
                          : `Billed to: ${scope.kindLabel} “${scope.displayName}”`
                      : isZh
                        ? '云端余额暂未同步，请点击右上角刷新重试'
                        : 'Cloud balance unavailable — click refresh to retry'}
                  </div>

                  {workspaces.length > 1 && (
                    <SelectDropdown
                      size="md"
                      placement="bottom-start"
                      disabled={billingBusy}
                      value={activeWorkspaceId}
                      testId="canvas-workspace-select"
                      ariaLabel={isZh ? '切换计费工作区' : 'Switch billing workspace'}
                      onValueChange={async (nextWorkspaceId) => {
                        if (!nextWorkspaceId || nextWorkspaceId === activeWorkspaceId) return;
                        trackUiClick('canvas_header', 'switch_workspace', { work_id: project.id });
                        setBillingBusy(true);
                        const updated = await selectOpenDesignWorkspace(nextWorkspaceId);
                        setBillingBusy(false);
                        if (updated) {
                          const nextScope = formatWorkspaceScope(updated, isZh);
                          const balText = updated.billing
                            ? ` (${formatUsd(updated.billing.balanceUsd)})`
                            : '';
                          pushToast(
                            isZh
                              ? `已切换至${nextScope.kindLabel}「${nextScope.displayName}」${balText}`
                              : `Switched to ${nextScope.kindLabel}: ${nextScope.displayName}${balText}`,
                            'success',
                          );
                        }
                      }}
                      options={workspaces.map((ws) => ({
                        value: ws.workspaceId,
                        label: formatWorkspaceOptionLabel(ws, isZh),
                      }))}
                    />
                  )}
                </div>

                <Divider hairline="subtle" />
              </>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-4)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--od-space-8)' }}>
                <span style={{ fontSize: 'var(--od-text-sm)', fontWeight: 500 }}>
                  {isZh ? '本项目预估花费' : 'Project spend (local est.)'}
                </span>
                <span
                  data-testid="canvas-popover-project-spend"
                  style={{
                    fontSize: 'var(--od-text-sm)',
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {formatUsd(projectSpendUsd)}
                </span>
              </div>
              <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
                {isZh
                  ? '根据当前项目画布节点模型估算累计，与 OpenDesign 云端实时余额独立统计。'
                  : 'Estimated from local canvas node runs, tracked separately from cloud balance.'}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)' }}>
              <Button
                type="button"
                variant="secondary"
                size="md"
                style={{ flex: 1 }}
                onClick={() => {
                  setBillingMenuOpen(false);
                  trackUiClick('canvas_header', 'open_usage_settings', { work_id: project.id });
                  openModal('settings', 'usage');
                }}
              >
                <span>{isZh ? '订阅与用量' : 'Usage & billing'}</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                style={{ flex: 1 }}
                onClick={() => {
                  setBillingMenuOpen(false);
                  trackUiClick('canvas_header', 'open_account_settings', { work_id: project.id });
                  openModal('settings', 'account');
                }}
              >
                <span>{isZh ? '账号与工作区' : 'Account'}</span>
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        {!hostChrome && agentDock === 'closed' && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="otv-subbar-agent-btn"
            icon={<Bot size={14} aria-hidden="true" />}
            onClick={() => {
              trackUiClick('canvas_header', 'reopen_agent', { work_id: project.id });
              if (waitingSession && project && activeCanvasId) useAppStore.getState().setActiveSession(project.id, waitingSession, activeCanvasId);
              setAgentDock('sidebar');
            }}
            title={reopenLabel}
            aria-label={reopenLabel}
            data-testid="reopen-agent-btn"
          >
            {waitingSession ? <span role="status">{reopenLabel}</span> : <span className="otv-subbar-label-actions">Agent</span>}
          </Button>
        )}

        {!hostChrome && !accountStatus?.signedIn && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="otv-subbar-signin-btn"
            icon={<LogIn size={13} aria-hidden="true" />}
            disabled={!accountAction}
            title={accountAction ? (locale === 'zh-CN' ? '登录' : 'Sign in') : t.app.hostSignInUnavailable}
            aria-label={locale === 'zh-CN' ? '登录' : 'Sign in'}
            data-testid="canvas-header-signin-btn"
            onClick={() => void loginOpenDesign({ hookId: 'canvas_avatar_signin' })}
          >
            <span className="otv-subbar-label-actions">{locale === 'zh-CN' ? '登录' : 'Sign in'}</span>
          </Button>
        )}

        {!hostChrome && (
        <Dropdown
          onOpenChange={(open) => {
            if (open) trackUiClick('canvas_header', 'open_account_menu', { work_id: project.id });
          }}
        >
          <DropdownTrigger
            render={
              <Avatar
                interactive
                size={28}
                variant="accent"
                fallback={avatarInitial}
                title={avatarTitle}
                data-icon-tooltip={t.workspace.accountMenu}
                aria-label={t.workspace.accountMenu}
              />
            }
          />
          <DropdownContent
            container={portalContainer}
            placement="bottom-end"
            positionerClassName="otv-od-positioner"
            style={{ width: 240 }}
          >
            <div style={{ padding: 'var(--od-space-6) var(--od-space-8)' }}>
              <div style={{ fontWeight: 600, fontSize: 'var(--od-text-sm)' }}>
                {accountStatus?.signedIn
                  ? accountStatus.displayName || accountStatus.email
                  : t.app.byokMode}
              </div>
              <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
                {accountStatus?.signedIn ? accountStatus.email : 'AtlasCloud / Local Keys'}
              </div>
              {accountStatus?.signedIn && (
                <div className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', marginTop: 'var(--od-space-2)' }}>
                  {!standalone ? t.app.balance : scope.isTeam
                    ? `${isZh ? '团队' : 'Team'} · ${scope.displayName}`
                    : scope.kindLabel}
                  {hostBalance ? ` · ${hostBalance}` : cloudBilling ? ` · ${formatUsd(cloudBilling.balanceUsd)}` : ''}
                </div>
              )}
            </div>
            <DropdownSeparator />
            <DropdownItem
              icon={<Building2 size={14} aria-hidden="true" />}
              onClick={() => {
                trackUiClick('canvas_header', 'open_account_settings', {
                  work_id: project.id,
                  trigger: 'account_menu',
                });
                openModal('settings', 'account');
              }}
            >
              {isZh ? '账号与工作区' : 'Account & workspace'}
            </DropdownItem>
            <DropdownItem
              icon={<Settings size={14} aria-hidden="true" />}
              onClick={() => {
                trackUiClick('canvas_header', 'open_budget_models', {
                  work_id: project.id,
                  trigger: 'account_menu',
                });
                openModal('settings', 'models');
              }}
            >
              {t.app.settings}
            </DropdownItem>
            {accountAction && (accountStatus?.signedIn ? (
              <DropdownItem
                icon={<LogOut size={14} aria-hidden="true" />}
                onClick={() => void logoutOpenDesign()}
              >
                {t.app.signOut}
              </DropdownItem>
            ) : (
              <DropdownItem
                icon={<LogIn size={14} aria-hidden="true" />}
                onClick={() => void loginOpenDesign({ hookId: 'canvas_avatar_signin' })}
              >
                {t.app.signIn}
              </DropdownItem>
            ))}
          </DropdownContent>
        </Dropdown>
        )}

        <Popover
          open={saveTemplateOpen}
          onOpenChange={(nextOpen) => {
            if (nextOpen) {
              trackUiClick('canvas_header', 'open_save_template', { work_id: project.id });
              setTemplateName(`${project.name} 模板`);
              setTemplateDesc(project.description ?? '');
            } else if (overflowAnchor === 'template') {
              setOverflowAnchor(null);
            }
            setSaveTemplateOpen(nextOpen);
          }}
        >
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="otv-subbar-save-template-btn"
                icon={<BookmarkPlus size={14} aria-hidden="true" />}
                data-testid="save-template-btn"
              >
                <span>{t.workspace.saveTemplate}</span>
              </Button>
            }
          />
          <PopoverContent
            placement="bottom-end"
            arrow={false}
            sideOffset={6}
            anchor={overflowAnchor === 'template' ? moreBtnRef : undefined}
            container={row2El}
            positionerClassName="otv-od-positioner"
            className="otv-popover"
            style={{
              width: 'min(260px, calc(100vw - 24px))',
              padding: 'var(--od-space-10)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--od-space-8)',
            }}
          >
            <PopoverTitle style={{ fontSize: 'var(--od-text-sm)' }}>{t.workspace.saveTemplate}</PopoverTitle>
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
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--od-space-6)' }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setSaveTemplateOpen(false)}
              >
                {t.app.cancel}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="otv-btn-primary"
                onClick={async () => {
                  if (!templateName.trim()) return;
                  const category = project.kind === 'comic-drama' ? 'comic-drama' : 'short-drama';
                  trackUiClick('canvas_header', 'save_template', {
                    option_value: category,
                    work_id: project.id,
                  });
                  await saveTemplate({
                    name: templateName.trim(),
                    description: templateDesc.trim() || undefined,
                    category,
                  });
                  setSaveTemplateOpen(false);
                }}
              >
                {t.app.save}
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        {!hostChrome && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="otv-subbar-share-btn"
            icon={<Share2 size={14} aria-hidden="true" />}
            onClick={() => {
              trackUiClick('canvas_header', 'open_export', {
                option_value: 'bundle',
                ...(activeProjectId ? { work_id: activeProjectId } : {}),
              });
              openModal('export', 'bundle');
            }}
            title={t.workspace.shareBundle}
            aria-label={t.workspace.shareBundle}
            data-testid="share-bundle-btn"
          >
            <span className="otv-subbar-label-chrome">{t.workspace.shareBundle}</span>
          </Button>
        )}

        <Dropdown
          open={moreMenuOpen}
          onOpenChange={(open) => {
            if (open) {
              trackUiClick('canvas_header', 'open_more_menu', { work_id: project.id });
              if (row2El) {
                setMoreMenuWidth(row2El.clientWidth);
              }
            }
            setMoreMenuOpen(open);
          }}
        >
          <DropdownTrigger
            render={
              <IconButton
                ref={moreBtnRef}
                type="button"
                variant="ghost"
                size="sm"
                className="otv-subbar-more-btn"
                title={isZh ? '更多操作' : 'More actions'}
                aria-label={isZh ? '更多操作' : 'More actions'}
                data-testid="canvas-subbar-more-btn"
                icon={<MoreHorizontal size={15} aria-hidden="true" />}
              />
            }
          />
          <DropdownContent
            container={portalContainer}
            placement="bottom-end"
            positionerClassName="otv-od-positioner"
            className="otv-subbar-more-menu"
            data-testid="canvas-subbar-more-menu"
          >
            {showSyncInMore && (
              <div className="otv-subbar-more-status" title={project.rootDir}>
                <Badge
                  dot
                  size="sm"
                  variant={syncState === 'synced' ? 'success' : syncState === 'syncing' ? 'warning' : 'danger'}
                />
                <span>{syncLabel}</span>
              </div>
            )}
            {showSyncInMore && (showUndoRedoInMore || hasWorkspaceMoreItems || showSignInInMore) && (
              <DropdownSeparator />
            )}

            {showUndoRedoInMore && (
              <>
                <DropdownItem
                  icon={<Undo2 size={14} aria-hidden="true" />}
                  disabled={!canUndo}
                  data-testid="more-menu-undo"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    trackUiClick('canvas_header', 'undo', {
                      work_id: project.id,
                      trigger: 'more_menu',
                    });
                    undo();
                  }}
                >
                  {t.workspace.undo}
                </DropdownItem>
                <DropdownItem
                  icon={<Redo2 size={14} aria-hidden="true" />}
                  disabled={!canRedo}
                  data-testid="more-menu-redo"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    trackUiClick('canvas_header', 'redo', {
                      work_id: project.id,
                      trigger: 'more_menu',
                    });
                    redo();
                  }}
                >
                  {t.workspace.redo}
                </DropdownItem>
              </>
            )}
            {showUndoRedoInMore && (hasWorkspaceMoreItems || showSignInInMore) && (
              <DropdownSeparator />
            )}

            {showJobsInMore && (
              <DropdownItem
                icon={<Activity size={14} aria-hidden="true" />}
                data-testid="more-menu-jobs"
                onClick={() => {
                  setMoreMenuOpen(false);
                  trackUiClick('canvas_header', 'open_jobs', {
                    work_id: project.id,
                    trigger: 'more_menu',
                  });
                  setOverflowAnchor('jobs');
                  setJobsMenuOpen(true);
                }}
              >
                {jobsTitle}
              </DropdownItem>
            )}
            {showModelsInMore && (
              <DropdownItem
                icon={<Sparkles size={14} aria-hidden="true" />}
                data-testid="more-menu-models"
                onClick={() => {
                  setMoreMenuOpen(false);
                  trackUiClick('canvas_header', 'open_budget_models', {
                    work_id: project.id,
                    trigger: 'more_menu',
                  });
                  openModal('settings', 'models');
                }}
              >
                {t.settings.modelManager}
              </DropdownItem>
            )}
            {showBillingInMore && (
              <DropdownItem
                icon={accountStatus?.signedIn && cloudBilling ? <Wallet size={14} aria-hidden="true" /> : <DollarSign size={14} aria-hidden="true" />}
                data-testid="more-menu-billing"
                onClick={() => {
                  setMoreMenuOpen(false);
                  trackUiClick('canvas_header', 'open_billing', {
                    work_id: project.id,
                    trigger: 'more_menu',
                  });
                  setOverflowAnchor('billing');
                  setBillingMenuOpen(true);
                }}
              >
                {billingSummaryLabel}
              </DropdownItem>
            )}
            {showSaveTemplateInMore && (
              <DropdownItem
                icon={<BookmarkPlus size={14} aria-hidden="true" />}
                data-testid="more-menu-save-template"
                onClick={() => {
                  setMoreMenuOpen(false);
                  trackUiClick('canvas_header', 'open_save_template', {
                    work_id: project.id,
                    trigger: 'more_menu',
                  });
                  setTemplateName(`${project.name} 模板`);
                  setTemplateDesc(project.description ?? '');
                  setOverflowAnchor('template');
                  setSaveTemplateOpen(true);
                }}
              >
                {t.workspace.saveTemplate}
              </DropdownItem>
            )}
            {showShareInMore && (
              <DropdownItem
                icon={<Share2 size={14} aria-hidden="true" />}
                data-testid="more-menu-share"
                onClick={() => {
                  setMoreMenuOpen(false);
                  trackUiClick('canvas_header', 'open_export', {
                    option_value: 'bundle',
                    trigger: 'more_menu',
                    work_id: project.id,
                  });
                  openModal('export', 'bundle');
                }}
              >
                {t.workspace.shareBundle}
              </DropdownItem>
            )}
            {hasWorkspaceMoreItems && showSignInInMore && <DropdownSeparator />}

            {showSignInInMore && (
              <DropdownItem
                icon={<LogIn size={14} aria-hidden="true" />}
                data-testid="more-menu-signin"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void loginOpenDesign({ hookId: 'canvas_avatar_signin' });
                }}
              >
                {isZh ? '登录' : 'Sign in'}
              </DropdownItem>
            )}
          </DropdownContent>
        </Dropdown>

        <Button
          type="button"
          variant="primary"
          size={hostChrome ? 'xs' : 'sm'}
          className="otv-subbar-export-btn"
          icon={<Download size={14} aria-hidden="true" />}
          onClick={() => {
            trackUiClick('canvas_header', 'open_export', {
              option_value: 'video',
              ...(activeProjectId ? { work_id: activeProjectId } : {}),
            });
            openModal('export', 'video');
          }}
          title={t.workspace.exportSettings}
          aria-label={t.workspace.exportSettings}
          data-testid="export-settings-btn"
        >
          <span className="otv-subbar-label-primary">{hostChrome ? (locale === 'zh-CN' ? '导出' : 'Export') : t.workspace.exportSettings}</span>
        </Button>
      </div>
      </div>

      {renameTarget && project.id === renameTarget.projectId && (
        <RenameCanvasDialog
          {...renameTarget}
          isZh={locale === 'zh-CN'}
          onClose={() => setRenameTarget(null)}
          returnFocus={switcherBtnRef}
        />
      )}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={cd.title}
        details={
          pendingDelete ? (
            <div
              className="otv-canvas-delete-summary"
              data-testid="delete-canvas-confirm-summary"
            >
              <div className="otv-canvas-delete-summary-head">
                <span className="otv-canvas-delete-name">{pendingDelete.name}</span>
                {pendingDelete.isActive && (
                  <span className="otv-canvas-switcher-active-pill">{cd.activeBadge}</span>
                )}
              </div>
              <div className="otv-canvas-delete-meta">
                <span>
                  {pendingDelete.nodeCount === 0
                    ? cd.emptyCanvasCount
                    : pendingDelete.nodeCount === 1
                      ? cd.nodeCountSingle
                      : cd.nodeCountPlural.replace('{count}', String(pendingDelete.nodeCount))}
                </span>
                {pendingDelete.hasDuplicateName && (
                  <>
                    <span className="otv-canvas-delete-meta-sep" aria-hidden="true">
                      ·
                    </span>
                    <span>
                      {cd.tabOrderLabel.replace('{n}', String(pendingDelete.positionIndex))}
                    </span>
                  </>
                )}
              </div>
              {pendingDelete.hasDuplicateName && (
                <p className="otv-canvas-delete-note">
                  {cd.duplicateHint.replace('{n}', String(pendingDelete.positionIndex))}
                </p>
              )}
              {pendingDelete.isActive && (
                <p className="otv-canvas-delete-note">{cd.switchActiveNotice}</p>
              )}
            </div>
          ) : null
        }
        description={
          pendingDelete
            ? pendingDelete.nodeCount === 0
              ? cd.impactEmpty
              : pendingDelete.nodeCount === 1
                ? cd.impactWithSingleNode
                : cd.impactWithNodes.replace('{count}', String(pendingDelete.nodeCount))
            : ''
        }
        error={deleteError}
        confirmLabel={deleteError ? cd.retryAction : cd.confirmAction}
        loadingLabel={cd.deleting}
        cancelLabel={t.app.cancel}
        closeLabel={t.app.close}
        confirmVariant="danger"
        loading={deletingCanvas}
        testId="delete-canvas-confirm-dialog"
        popupAttrs={pendingDelete ? { 'data-canvas-id': pendingDelete.canvasId } : undefined}
        finalFocusRef={switcherBtnRef}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={handleCancelDelete}
      />
    </div>
  );
}
