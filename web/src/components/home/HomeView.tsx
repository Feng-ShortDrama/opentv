import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  Bot,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  FolderOpen,
  Gem,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { useNavigate } from 'react-router';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';
import { AgentModelPicker } from '../agent/AgentModelPicker';
import { useReadTaskResults } from '../agent/useReadTaskResults';
import '../agent/agent-panel.css';

export function HomeView() {
  const t = useI18n();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const projects = useAppStore((s) => s.projects);
  const projectsLoaded = useAppStore((s) => s.projectsLoaded);
  const models = useAppStore((s) => s.models);
  const userSettings = useAppStore((s) => s.userSettings);
  const agentTasks = useAppStore((s) => s.agentTasks);
  const openAgentTask = useAppStore((s) => s.openAgentTask);
  const announcementDismissed = useAppStore((s) => s.announcementDismissed);
  const dismissAnnouncement = useAppStore((s) => s.dismissAnnouncement);
  const createProject = useAppStore((s) => s.createProject);
  const deleteProject = useAppStore((s) => s.deleteProject);
  const importProjectZip = useAppStore((s) => s.importProjectZip);
  const openModal = useAppStore((s) => s.openModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const textModels = models.filter((m) => m.modality === 'text');
  const [prompt, setPrompt] = useState('');
  const [selectedKind, setSelectedKind] = useState<'short-drama' | 'comic-drama' | 'video'>('short-drama');
  const [selectedAgentId, setSelectedAgentId] = useState(() => {
    const id = userSettings.defaultAgent?.agentId;
    return !id || id === 'builtin' || id === 'native' ? 'opentv-native' : id;
  });
  const [selectedModelId, setSelectedModelId] = useState(
    () => userSettings.defaultAgent?.modelId || textModels[0]?.id || 'deepseek-ai/deepseek-v4.1-flash',
  );
  const [selectedReasoning, setSelectedReasoning] = useState<string | undefined>(
    () => userSettings.defaultAgent?.reasoning,
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const { isUnread } = useReadTaskResults();

  useEffect(() => {
    if (
      selectedAgentId === 'opentv-native' &&
      textModels.length > 0 &&
      !textModels.some((m) => m.id === selectedModelId)
    ) {
      setSelectedModelId(textModels[0].id);
    }
  }, [selectedAgentId, textModels, selectedModelId]);

  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const pillRailRef = useRef<HTMLDivElement | null>(null);
  const pillTrackRef = useRef<HTMLDivElement | null>(null);
  const [railScroll, setRailScroll] = useState({
    hasOverflow: false,
    canScrollLeft: false,
    canScrollRight: false,
  });

  const updateRailScroll = useCallback(() => {
    const railEl = pillRailRef.current;
    const el = pillTrackRef.current;
    if (!railEl || !el) return;
    const hasOverflow = el.scrollWidth - railEl.clientWidth > 2;
    if (!hasOverflow && el.scrollLeft !== 0) {
      el.scrollLeft = 0;
    }
    const canScrollLeft = hasOverflow && el.scrollLeft > 2;
    const canScrollRight = hasOverflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setRailScroll((prev) =>
      prev.hasOverflow === hasOverflow &&
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight
        ? prev
        : { hasOverflow, canScrollLeft, canScrollRight },
    );
  }, []);

  useEffect(() => {
    const el = composerInputRef.current;
    if (!el) return;
    if (!prompt) {
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [prompt]);

  useEffect(() => {
    const railEl = pillRailRef.current;
    const el = pillTrackRef.current;
    if (!railEl || !el) return;
    updateRailScroll();
    const ro = new ResizeObserver(() => updateRailScroll());
    ro.observe(railEl);
    const onScroll = () => updateRailScroll();
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth - el.clientWidth > 2 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
    };
  }, [locale, updateRailScroll]);

  const handleNewCanvas = async () => {
    setCreating(true);
    try {
      const idx = projects.length + 1;
      const created = await createProject({
        name: locale === 'zh-CN' ? `新建短剧画布 ${idx}` : `New Canvas ${idx}`,
        kind: 'short-drama',
        aspectRatio: '9:16',
      });
      const cid = useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
    } finally {
      setCreating(false);
    }
  };

  const handleFillQuery = (text: string, kind: 'short-drama' | 'comic-drama' | 'video') => {
    setPrompt(text);
    setSelectedKind(kind);
    requestAnimationFrame(() => {
      const el = composerInputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(text.length, text.length);
    });
  };

  const handleComposerLaunch = async (
    overridePrompt?: string,
    kind: 'short-drama' | 'comic-drama' | 'video' = selectedKind,
  ) => {
    const finalPrompt = (overridePrompt ?? prompt).trim();
    if (!finalPrompt) return;
    setCreating(true);
    try {
      const shortTitle = finalPrompt.replace(/\s+/g, ' ').slice(0, 18);
      const created = await createProject({
        name: shortTitle || (locale === 'zh-CN' ? 'AI 创作项目' : 'AI Studio Project'),
        kind,
        aspectRatio: '9:16',
        description: finalPrompt,
        initialPrompt: finalPrompt,
        launchAgent: true,
        agentId: selectedAgentId,
        modelId: selectedModelId,
        reasoning: selectedReasoning,
      });
      setPrompt('');
      setSelectedKind('short-drama');
      const cid = useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to launch project', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleZipChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const imported = await importProjectZip(file);
      pushToast(locale === 'zh-CN' ? '项目包导入成功' : 'Project imported', 'success');
      const cid = useAppStore.getState().activeCanvasId ?? imported.activeCanvasId ?? imported.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(imported.id, 'canvas', cid));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Import failed', 'error');
    }
  };

  const filteredProjects = projects.filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return p.name.toLowerCase().includes(q) || p.rootDir.toLowerCase().includes(q);
  });

  const quickPills: Array<{
    id: string;
    label: string;
    prompt: string;
    kind: 'short-drama' | 'comic-drama' | 'video';
  }> = [
    {
      id: 'shortDrama',
      label: t.home.quickPills.shortDrama.label,
      prompt: t.home.quickPills.shortDrama.prompt,
      kind: 'short-drama',
    },
    {
      id: 'comicDrama',
      label: t.home.quickPills.comicDrama.label,
      prompt: t.home.quickPills.comicDrama.prompt,
      kind: 'comic-drama',
    },
    {
      id: 'lowCostVideo',
      label: t.home.quickPills.lowCostVideo.label,
      prompt: t.home.quickPills.lowCostVideo.prompt,
      kind: 'video',
    },
    {
      id: 'productPromo',
      label: t.home.quickPills.productPromo.label,
      prompt: t.home.quickPills.productPromo.prompt,
      kind: 'video',
    },
    {
      id: 'xianxiaOpening',
      label: t.home.quickPills.xianxiaOpening.label,
      prompt: t.home.quickPills.xianxiaOpening.prompt,
      kind: 'short-drama',
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="home-view">
      {!announcementDismissed && (
        <div className="otv-announcement">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 220px' }}>
            <span className="otv-badge otv-announcement-badge">
              <Gem size={11} />
              <span>1/10 COST</span>
            </span>
            <span style={{ fontSize: 13, fontWeight: 500, wordBreak: 'break-word' }}>{t.home.announcement}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => openModal('pricing')}
            >
              <span>{t.home.viewModels}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Button>
            <IconButton
              type="button"
              variant="ghost"
              size="sm"
              className="otv-announcement-close"
              onClick={dismissAnnouncement}
              aria-label="Dismiss banner"
              icon={<X size={14} aria-hidden="true" />}
            />
          </div>
        </div>
      )}

      {/* LibTV-style 3:1 Asymmetric Dotted-Matrix Hero Cards */}
      <div className="otv-action-grid-2">
        <Button
          type="button"
          variant="plain"
          className="otv-hero-card"
          onClick={() => void handleNewCanvas()}
          disabled={creating}
          data-testid="new-canvas-card"
        >
          <span className="otv-hero-plus-tile">
            <Plus size={22} strokeWidth={2.2} aria-hidden="true" />
          </span>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{t.home.newCanvasTitle}</div>
        </Button>

        <div className="otv-hero-card" style={{ cursor: 'default' }}>
          <FolderOpen size={36} strokeWidth={1.4} className="otv-subtle" aria-hidden="true" />
          <div style={{ fontSize: 14, fontWeight: 600 }}>{t.home.importLocalTitle}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Button
              type="button"
              variant="secondary"
              size="md"
              icon={<FolderOpen size={12} aria-hidden="true" />}
              onClick={() => openModal('link-folder')}
              data-testid="link-folder-btn"
            >
              <span>{t.home.linkFolder}</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => zipInputRef.current?.click()}
            >
              <span>ZIP</span>
            </Button>
            <input
              ref={zipInputRef}
              type="file"
              accept=".zip,.opentv.zip"
              style={{ display: 'none' }}
              onChange={(e) => {
                void handleZipChange(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
          </div>
        </div>
      </div>

      {/* Central LibTV-style Capsule Agent Creation Composer */}
      <section className="otv-composer-card">
        <div className="otv-composer-inner">
          <div className="otv-composer-agent-bar">
            <span className="otv-composer-agent-badge" data-testid="home-composer-agent-badge">
              <span className="otv-composer-agent-dot" aria-hidden="true" />
              <Bot size={12} strokeWidth={2} />
              <span>{t.home.composerAgentBadge}</span>
            </span>
            <span className="otv-composer-agent-hint">{t.home.composerAgentHint}</span>
          </div>

          <div className="otv-composer-pill-bar">
            <IconButton
              type="button"
              variant="ghost"
              size="md"
              className="rounded-full otv-composer-attach-btn"
              title={t.home.linkFolder}
              aria-label={t.home.linkFolder}
              icon={<Plus size={16} strokeWidth={1.8} aria-hidden="true" />}
              onClick={() => openModal('link-folder')}
            />

            <textarea
              ref={composerInputRef}
              rows={1}
              placeholder={t.home.composerPlaceholder}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (
                  !e.nativeEvent.isComposing &&
                  (e.metaKey || e.ctrlKey || !e.shiftKey) &&
                  e.key === 'Enter'
                ) {
                  if (prompt.trim()) {
                    e.preventDefault();
                    void handleComposerLaunch();
                  }
                }
              }}
              data-testid="home-composer-input"
            />

            <IconButton
              type="button"
              variant="plain"
              className="otv-composer-send-circle"
              disabled={creating || !prompt.trim()}
              onClick={() => void handleComposerLaunch()}
              title={t.home.composerLaunch}
              aria-label={t.home.composerLaunch}
              icon={<ArrowUp size={16} strokeWidth={2.2} aria-hidden="true" />}
              data-testid="home-composer-launch"
            />
          </div>

          <div ref={pillRailRef} className="otv-composer-rail">
            {railScroll.hasOverflow && (
              <button
                type="button"
                className="otv-composer-rail-arrow"
                disabled={!railScroll.canScrollLeft}
                onClick={() => pillTrackRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
                title={t.home.composerScrollLeft}
                aria-label={t.home.composerScrollLeft}
                data-testid="home-query-rail-left"
              >
                <ChevronLeft size={14} />
              </button>
            )}

            <div
              ref={pillTrackRef}
              className={`otv-composer-rail-track ${railScroll.hasOverflow ? 'is-overflowing' : ''}`}
              data-fade-left={railScroll.canScrollLeft ? 'true' : undefined}
              data-fade-right={railScroll.canScrollRight ? 'true' : undefined}
            >
              {quickPills.map((pill) => {
                const isActive = prompt.trim() === pill.prompt.trim();
                return (
                  <button
                    key={pill.id}
                    type="button"
                    className={`otv-pill otv-composer-query-pill ${isActive ? 'active' : ''}`}
                    title={pill.prompt}
                    onClick={() => handleFillQuery(pill.prompt, pill.kind)}
                    data-testid={`home-query-pill-${pill.id}`}
                  >
                    <span>{pill.label}</span>
                    <ArrowUpLeft size={12} className="otv-composer-query-pill-icon" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            {railScroll.hasOverflow && (
              <button
                type="button"
                className="otv-composer-rail-arrow"
                disabled={!railScroll.canScrollRight}
                onClick={() => pillTrackRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
                title={t.home.composerScrollRight}
                aria-label={t.home.composerScrollRight}
                data-testid="home-query-rail-right"
              >
                <ChevronRight size={14} />
              </button>
            )}
          </div>

          <div className="otv-composer-meta-row">
            <AgentModelPicker
              agentId={selectedAgentId}
              modelId={selectedModelId}
              reasoning={selectedReasoning}
              align="start"
              isZh={locale === 'zh-CN'}
              onSelect={(next) => {
                setSelectedAgentId(next.agentId);
                setSelectedModelId(next.modelId);
                setSelectedReasoning(next.reasoning);
              }}
            />
          </div>
        </div>
      </section>

      {agentTasks.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="otv-form-row">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={14} className="otv-subtle" />
              <h2 style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>
                {locale === 'zh-CN' ? '最近 Agent 任务' : 'Recent Agent Tasks'}
              </h2>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
            {agentTasks.slice(0, 6).map((task) => {
              const unread = isUnread(task);
              return (
                <button
                  key={`${task.projectId}:${task.id}`}
                  type="button"
                  className="otv-card otv-card-pad"
                  style={{
                    minWidth: 210,
                    maxWidth: 250,
                    flexShrink: 0,
                    padding: '10px 12px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                  onClick={() => void openAgentTask(task.projectId, task.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                    {task.state === 'running' ? (
                      <Loader2 size={12} className="otv-spin" />
                    ) : unread ? (
                      <span className="otv-unread-dot" />
                    ) : (
                      <span className={`otv-state-dot is-${task.state}`} />
                    )}
                    <span className="otv-truncate" style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {task.title}
                    </span>
                  </div>
                  <div className="otv-subtle otv-truncate" style={{ fontSize: 11 }}>
                    {task.projectName ? `${task.projectName} · ` : ''}{task.agentId} · {task.messageCount}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Projects Grid (Frameless LibTV Cards) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="otv-form-row" style={{ flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{t.home.recentProjects}</h2>
            {projectsLoaded && (
              <span className="otv-subtle" style={{ fontSize: 12 }}>{projects.length}</span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', maxWidth: '100%' }}>
            <div className="otv-search-wrap" style={{ width: 220, maxWidth: '100%' }}>
              <Search size={14} className="otv-subtle" />
              <input
                type="text"
                placeholder={t.home.searchProjects}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            {projects.length > 8 && (
              <Button type="button" variant="secondary" size="lg" onClick={() => void navigate('/projects')}>
                <span>{t.home.allProjects}</span>
              </Button>
            )}
          </div>
        </div>

        {!projectsLoaded && projects.length === 0 ? (
          <div className="otv-grid-4" aria-busy="true">
            {[0, 1].map((idx) => (
              <div key={idx} className="otv-project-skeleton">
                <div className="otv-project-skeleton-thumb" />
                <div className="otv-project-skeleton-line" style={{ width: '64%' }} />
                <div className="otv-project-skeleton-line" style={{ width: '40%', height: 10 }} />
              </div>
            ))}
          </div>
        ) : filteredProjects.length === 0 ? (
          <div
            className="otv-card otv-card-pad"
            style={{ alignItems: 'center', padding: '36px 20px', textAlign: 'center' }}
          >
            <Clapperboard size={28} className="otv-subtle" />
            <p className="otv-muted" style={{ margin: '10px 0 0' }}>
              {t.home.noProjects}
            </p>
          </div>
        ) : (
          <div className="otv-grid-4">
            {filteredProjects.slice(0, 8).map((p) => (
              <div
                key={p.id}
                className="otv-project-card"
                style={{ cursor: 'pointer' }}
                onClick={() =>
                  void navigate(
                    buildWorkspacePath(p.id, 'canvas', p.activeCanvasId ?? p.canvases?.[0]?.id),
                  )
                }
                data-testid={`project-card-${p.id}`}
              >
                <div className="otv-project-thumb">
                  {p.coverAssetPath ? (
                    <img
                      src={`/api/projects/${encodeURIComponent(p.id)}/assets/file?path=${encodeURIComponent(p.coverAssetPath)}`}
                      alt={p.name}
                    />
                  ) : (
                    <Clapperboard size={26} strokeWidth={1.4} className="otv-subtle" />
                  )}
                  <span
                    className="otv-badge otv-project-thumb-overlay"
                    style={{ position: 'absolute', top: 8, left: 8 }}
                  >
                    {p.aspectRatio}
                  </span>
                  <IconButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="otv-project-thumb-overlay"
                    style={{
                      position: 'absolute',
                      top: 6,
                      right: 6,
                      background: 'var(--otv-elevated)',
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteProject(p.id);
                    }}
                    title={t.app.delete}
                    aria-label={t.app.delete}
                    icon={<Trash2 size={13} aria-hidden="true" />}
                  />
                </div>
                <div className="otv-project-body">
                  <div
                    style={{
                      fontWeight: 500,
                      fontSize: 13,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {p.name}
                  </div>
                  <div className="otv-form-row">
                    <span className="otv-subtle" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={11} />
                      {new Date(p.updatedAt).toLocaleDateString()}
                    </span>
                    {(p.totalCostUsd ?? 0) > 0 && (
                      <span className="otv-subtle" style={{ fontSize: 11 }}>
                        ${(p.totalCostUsd ?? 0).toFixed(3)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
