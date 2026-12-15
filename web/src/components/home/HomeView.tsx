import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Clapperboard,
  Clock,
  FileArchive,
  FolderOpen,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from 'open-design-ui/badge';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from 'open-design-ui/dropdown';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from 'open-design-ui/popover';
import { useNavigate } from 'react-router';
import type { FeaturedCanvasCase } from '../../data/featuredCases';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';
import { SelectDropdown } from '../common/SelectDropdown';
import { HomeTemplates } from './HomeTemplates';

export function HomeView() {
  const t = useI18n();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const projects = useAppStore((s) => s.projects);
  const projectsLoaded = useAppStore((s) => s.projectsLoaded);
  const models = useAppStore((s) => s.models);
  const localAgents = useAppStore((s) => s.localAgents);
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
  const [selectedAgentId, setSelectedAgentId] = useState('opentv-native');
  const [selectedModelId, setSelectedModelId] = useState(
    textModels[0]?.id ?? 'deepseek-ai/deepseek-v4.1-flash',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [openingCaseId, setOpeningCaseId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (textModels.length > 0 && !textModels.some((m) => m.id === selectedModelId)) {
      setSelectedModelId(textModels[0].id);
    }
  }, [textModels, selectedModelId]);

  const busy = creating || openingCaseId !== null || !projectsLoaded;
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const handleNewCanvas = async () => {
    if (busy) return;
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
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to create project', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleComposerLaunch = async () => {
    const finalPrompt = prompt.trim();
    if (busy || !finalPrompt) return;
    setCreating(true);
    try {
      const shortTitle = finalPrompt.replace(/\s+/g, ' ').slice(0, 18);
      const created = await createProject({
        name: shortTitle || (locale === 'zh-CN' ? 'AI 创作项目' : 'AI Studio Project'),
        kind: 'short-drama',
        aspectRatio: '9:16',
        description: finalPrompt,
        initialPrompt: finalPrompt,
        launchAgent: true,
        agentId: selectedAgentId,
        modelId: selectedModelId,
      });
      setPrompt('');
      const cid = useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to launch project', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleZipChange = async (file: File | undefined) => {
    if (!file || busy) return;
    setCreating(true);
    try {
      const imported = await importProjectZip(file);
      pushToast(locale === 'zh-CN' ? '项目包导入成功' : 'Project imported', 'success');
      const cid = useAppStore.getState().activeCanvasId ?? imported.activeCanvasId ?? imported.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(imported.id, 'canvas', cid));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Import failed', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenFeaturedCase = async (item: FeaturedCanvasCase) => {
    if (busy) return;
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
      void navigate(buildWorkspacePath(created.id, 'canvas', cid), {
        state: { remixedTemplateId: item.serverTemplateId },
      });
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

  const filteredProjects = projects.filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return p.name.toLowerCase().includes(q) || p.rootDir.toLowerCase().includes(q);
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="home-view">
      {!announcementDismissed && (
        <div className="otv-announcement">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 220px' }}>
            <span className="otv-badge otv-badge-cyan">1/10 COST</span>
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
              onClick={dismissAnnouncement}
              aria-label={t.home.dismissBanner} data-testid="dismiss-banner"
              icon={<X size={14} aria-hidden="true" />}
            />
          </div>
        </div>
      )}

      <section className="otv-composer-card" aria-label={t.home.composerTitle}>
        <textarea
          rows={2}
          aria-label={t.home.composerPlaceholder}
          placeholder={t.home.composerPlaceholder}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleComposerLaunch();
            }
          }}
          data-testid="home-composer-input"
        />
        <div className="otv-composer-controls">
          <Dropdown>
            <DropdownTrigger render={
              <IconButton type="button" variant="secondary" size="lg" className="rounded-full"
                icon={<Plus size={17} aria-hidden="true" />} disabled={busy}
                aria-label={t.home.createOrImport} title={t.home.createOrImport} data-testid="home-create-menu" />
            } />
            <DropdownContent placement="bottom-start" positionerClassName="otv-od-positioner">
              <DropdownItem data-testid="new-canvas-card" onClick={() => void handleNewCanvas()}>
                <Plus size={15} aria-hidden="true" />{t.home.newCanvasTitle}
              </DropdownItem>
              <DropdownItem data-testid="link-folder-btn" onClick={() => openModal('link-folder')}>
                <FolderOpen size={15} aria-hidden="true" />{t.home.linkFolder}
              </DropdownItem>
              <DropdownItem data-testid="home-import-zip" onClick={() => zipInputRef.current?.click()}>
                <FileArchive size={15} aria-hidden="true" />{t.home.importZip}
              </DropdownItem>
            </DropdownContent>
          </Dropdown>
          <input ref={zipInputRef} type="file" accept=".zip,.opentv.zip" hidden
            onChange={(e) => {
              void handleZipChange(e.currentTarget.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
          <Popover>
            <PopoverTrigger render={
              <Button type="button" variant="ghost" size="md" data-testid="home-settings"
                icon={<SlidersHorizontal size={14} aria-hidden="true" />}>
                {t.home.creationSettings}
              </Button>
            } />
            <PopoverContent placement="bottom-start" positionerClassName="otv-od-positioner"
              className="otv-composer-settings">
              <PopoverTitle>{t.home.creationSettings}</PopoverTitle>
              <span>Agent</span>
              <SelectDropdown
                value={selectedAgentId} onValueChange={setSelectedAgentId}
                ariaLabel="Agent" testId="home-agent"
                options={[
                  { value: 'opentv-native', label: locale === 'zh-CN' ? 'OpenTV 内置创作 Agent' : 'OpenTV Built-in Agent' },
                  ...localAgents.filter(a => a.installed).map(a => ({
                    value: a.id, label: `${a.label} (${a.version ?? 'CLI'})`,
                  })),
                ]}
              />
              <span>{t.home.model}</span>
              <SelectDropdown
                value={selectedModelId} onValueChange={setSelectedModelId}
                ariaLabel={t.home.model} testId="home-model"
                options={textModels.map(m => ({
                  value: m.id, label: m.priceLabel ? `${m.displayName} (${m.priceLabel})` : m.displayName,
                }))}
              />
            </PopoverContent>
          </Popover>
          <IconButton type="button" variant="primary" size="lg" className="rounded-full"
            disabled={busy || !prompt.trim()} onClick={() => void handleComposerLaunch()}
            title={t.home.composerLaunch} aria-label={t.home.composerLaunch}
            icon={<ArrowUp size={17} strokeWidth={2.2} aria-hidden="true" />}
            data-testid="home-composer-launch"
          />
        </div>
      </section>

      <HomeTemplates busy={busy} openingCaseId={openingCaseId} onUse={handleOpenFeaturedCase} />

      {/* Recent Projects Grid (Shown when user has projects or is searching) */}
      {(projects.length > 0 || searchQuery.trim().length > 0) && (
      <section data-testid="home-recent" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-12)' }}>
        <div className="otv-form-row" style={{ flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{t.home.recentProjects}</h2>
            {projectsLoaded && (
              <Badge count={projects.length} showZero variant="neutral" size="sm" />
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
      )}
    </div>
  );
}
