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
  GitBranch,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from 'open-design-ui/badge';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { useNavigate } from 'react-router';
import { FEATURED_CANVAS_CASES, type FeaturedCanvasCase, type FeaturedCategory } from '../../data/featuredCases';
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
  const createProjectFromTemplate = useAppStore((s) => s.createProjectFromTemplate);
  const setNodes = useAppStore((s) => s.setNodes);
  const setEdges = useAppStore((s) => s.setEdges);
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
  const [featuredCategory, setFeaturedCategory] = useState<FeaturedCategory>('all');
  const [openingCaseId, setOpeningCaseId] = useState<string | null>(null);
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

  const handleOpenFeaturedCase = async (item: FeaturedCanvasCase) => {
    if (openingCaseId) return;
    setOpeningCaseId(item.id);
    try {
      const title = locale === 'zh-CN' ? item.titleZh : item.titleEn;
      let created;
      if (item.serverTemplateId) {
        created = await createProjectFromTemplate(item.serverTemplateId, title);
      } else {
        created = await createProject({
          name: title,
          kind: item.kind,
          aspectRatio: item.aspectRatio,
          description: locale === 'zh-CN' ? item.subtitleZh : item.subtitleEn,
        });
        if (item.buildGraph) {
          const graph = item.buildGraph();
          setNodes(graph.nodes, false);
          setEdges(graph.edges, true);
        }
      }
      const cid = useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
      pushToast(
        locale === 'zh-CN' ? `已打开「${title}」，可直接微调或运行` : `Opened "${title}" in canvas`,
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to open template', 'error');
    } finally {
      setOpeningCaseId(null);
    }
  };

  const visibleFeaturedCases = FEATURED_CANVAS_CASES.filter(
    (c) => featuredCategory === 'all' || c.category === featuredCategory,
  );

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-10)', minWidth: 0, flex: '1 1 220px' }}>
            <span className="otv-badge otv-announcement-badge">
              <Gem size={11} />
              <span>1/10 COST</span>
            </span>
            <span style={{ fontSize: 13, fontWeight: 500, wordBreak: 'break-word' }}>{t.home.announcement}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)', flexShrink: 0, flexWrap: 'wrap' }}>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)', flexWrap: 'wrap', justifyContent: 'center' }}>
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
              <Button variant="plain"
                type="button"
                className="otv-composer-rail-arrow"
                disabled={!railScroll.canScrollLeft}
                onClick={() => pillTrackRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
                title={t.home.composerScrollLeft}
                aria-label={t.home.composerScrollLeft}
                data-testid="home-query-rail-left"
              >
                <ChevronLeft size={14} />
              </Button>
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
                  <Button variant="plain"
                    key={pill.id}
                    type="button"
                    className={`otv-pill otv-composer-query-pill ${isActive ? 'active' : ''}`}
                    title={pill.prompt}
                    onClick={() => handleFillQuery(pill.prompt, pill.kind)}
                    data-testid={`home-query-pill-${pill.id}`}
                  >
                    <span>{pill.label}</span>
                    <ArrowUpLeft size={12} className="otv-composer-query-pill-icon" aria-hidden="true" />
                  </Button>
                );
              })}
            </div>

            {railScroll.hasOverflow && (
              <Button variant="plain"
                type="button"
                className="otv-composer-rail-arrow"
                disabled={!railScroll.canScrollRight}
                onClick={() => pillTrackRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
                title={t.home.composerScrollRight}
                aria-label={t.home.composerScrollRight}
                data-testid="home-query-rail-right"
              >
                <ChevronRight size={14} />
              </Button>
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
        <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-10)' }}>
          <div className="otv-form-row">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--od-space-6)' }}>
              <Sparkles size={14} className="otv-subtle" />
              <h2 style={{ margin: 0, fontSize: 'var(--od-text-md)', fontWeight: 600 }}>
                {locale === 'zh-CN' ? '最近 Agent 任务' : 'Recent Agent Tasks'}
              </h2>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 'var(--od-space-8)', overflowX: 'auto', paddingBottom: 'var(--od-space-4)' }}>
            {agentTasks.slice(0, 6).map((task) => {
              const unread = isUnread(task);
              return (
                <Button variant="plain"
                  key={`${task.projectId}:${task.id}`}
                  type="button"
                  className="otv-card otv-card-pad"
                  style={{
                    minWidth: 210,
                    maxWidth: 250,
                    flexShrink: 0,
                    padding: 'var(--od-space-10) var(--od-space-12)',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--od-space-4)',
                  }}
                  onClick={() => void openAgentTask(task.projectId, task.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)', width: '100%' }}>
                    {task.state === 'running' ? (
                      <Loader2 size={12} className="otv-spin" />
                    ) : unread ? (
                      <span className="otv-unread-dot" />
                    ) : (
                      <span className={`otv-state-dot is-${task.state}`} />
                    )}
                    <span className="otv-truncate" style={{ fontSize: 'var(--od-text-sm)', fontWeight: 600 }}>
                      {task.title}
                    </span>
                  </div>
                  <div className="otv-subtle otv-truncate" style={{ fontSize: 'var(--od-text-xs)' }}>
                    {task.projectName ? `${task.projectName} · ` : ''}{task.agentId} · {task.messageCount}
                  </div>
                </Button>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Projects Grid (Shown when user has projects or is searching) */}
      {(projects.length > 0 || searchQuery.trim().length > 0) && (
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="otv-form-row" style={{ flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)' }}>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{t.home.recentProjects}</h2>
            {projectsLoaded && (
              <Badge count={projects.length} showZero variant="neutral" size="sm" />
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)', flexWrap: 'wrap', maxWidth: '100%' }}>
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

        {filteredProjects.length === 0 ? (
          <div
            className="otv-card otv-card-pad"
            style={{ alignItems: 'center', padding: 'var(--od-space-24) var(--od-space-16)', textAlign: 'center' }}
          >
            <p className="otv-muted" style={{ margin: 0, fontSize: 'var(--od-text-sm)' }}>
              {locale === 'zh-CN' ? '没有匹配的本地项目' : 'No matching local projects'}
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
                    <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', display: 'inline-flex', alignItems: 'center', gap: 'var(--od-space-4)' }}>
                      <Clock size={11} />
                      {new Date(p.updatedAt).toLocaleDateString()}
                    </span>
                    {(p.totalCostUsd ?? 0) > 0 && (
                      <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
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
      )}

      {/* LibTV-style Featured Short-Drama & Motion-Comic Canvas Wall */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-12)' }} data-testid="home-featured-wall">
        <div className="otv-form-row" style={{ flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-14)', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 'var(--od-text-body)', fontWeight: 600 }}>
              {locale === 'zh-CN' ? '创作精选 · 一键试跑短漫剧画布' : 'Featured · One-Click Short Drama & Comic Canvases'}
            </h2>
            <div className="otv-featured-tabs">
              {(
                [
                  { id: 'all', zh: '全部 (8)', en: 'All (8)' },
                  { id: 'short-drama', zh: '竖屏短剧', en: 'Short Drama' },
                  { id: 'comic-drama', zh: '国风漫剧', en: 'Motion Comic' },
                  { id: 'workflow', zh: '进阶工作流', en: 'Workflows' },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  variant="plain"
                  className={`otv-featured-tab ${featuredCategory === tab.id ? 'active' : ''}`}
                  onClick={() => setFeaturedCategory(tab.id)}
                >
                  {locale === 'zh-CN' ? tab.zh : tab.en}
                </Button>
              ))}
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void navigate('/featured')}
          >
            <span>{locale === 'zh-CN' ? '全部模板' : 'All Templates'}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Button>
        </div>

        <div className="otv-grid-4">
          {visibleFeaturedCases.map((item) => {
            const isOpening = openingCaseId === item.id;
            const title = locale === 'zh-CN' ? item.titleZh : item.titleEn;
            const subtitle = locale === 'zh-CN' ? item.subtitleZh : item.subtitleEn;
            return (
              <Button
                key={item.id}
                type="button"
                variant="plain"
                className="otv-featured-card"
                disabled={Boolean(openingCaseId)}
                onClick={() => void handleOpenFeaturedCase(item)}
                data-testid={`featured-case-${item.id}`}
              >
                <div className="otv-featured-poster" style={{ background: item.posterGradient }}>
                  <div
                    className="otv-featured-poster-glow"
                    style={{ background: `radial-gradient(circle at 78% 28%, ${item.posterAccent}55 0%, transparent 62%)` }}
                  />
                  <div className="otv-featured-poster-top">
                    <span className="otv-featured-pill-dark">{item.aspectRatio}</span>
                    <span className="otv-featured-pill-dark">
                      {locale === 'zh-CN' ? item.badgeZh : item.badgeEn}
                    </span>
                  </div>
                  <div className="otv-featured-poster-center">
                    <span className="otv-featured-poster-kicker" style={{ color: item.posterAccent }}>
                      {locale === 'zh-CN' ? item.posterTagZh : item.posterTagEn}
                    </span>
                    <span className="otv-featured-poster-title">{title.split('·')[0].trim()}</span>
                  </div>
                  <div className="otv-featured-poster-cta">
                    {isOpening ? <Loader2 size={13} className="otv-spin" /> : <GitBranch size={13} />}
                    <span>{isOpening ? (locale === 'zh-CN' ? '创建中…' : 'Opening…') : locale === 'zh-CN' ? '打开画布' : 'Open Canvas'}</span>
                  </div>
                </div>

                <div className="otv-featured-meta">
                  <div className="otv-featured-title">{title}</div>
                  <div className="otv-featured-sub" title={subtitle}>
                    <span>{item.nodeCount} {locale === 'zh-CN' ? '节点' : 'nodes'}</span>
                    <span>·</span>
                    <span>{item.estCost}</span>
                    <span>·</span>
                    <span className="otv-featured-sub-desc">{subtitle}</span>
                  </div>
                </div>
              </Button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
