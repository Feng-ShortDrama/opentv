import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ArrowUp,
  FileArchive,
  FolderOpen,
  Plus,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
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
  const createProject = useAppStore((s) => s.createProject);
  const createProjectFromTemplate = useAppStore((s) => s.createProjectFromTemplate);
  const setNodes = useAppStore((s) => s.setNodes);
  const setEdges = useAppStore((s) => s.setEdges);
  const importProjectZip = useAppStore((s) => s.importProjectZip);
  const openModal = useAppStore((s) => s.openModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const textModels = models.filter((m) => m.modality === 'text');
  const [prompt, setPrompt] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState('opentv-native');
  const [selectedModelId, setSelectedModelId] = useState(
    textModels[0]?.id ?? 'deepseek-ai/deepseek-v4.1-flash',
  );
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

  return (
    <div className="otv-home-view" data-testid="home-view">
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

      <div className="otv-home-actions">
        <Button type="button" variant="secondary" size="lg" data-testid="new-canvas-card"
          disabled={busy} onClick={() => void handleNewCanvas()} icon={<Plus size={15} aria-hidden="true" />}>
          {t.home.newCanvasTitle}
        </Button>
        <Dropdown>
          <DropdownTrigger render={
            <Button type="button" variant="secondary" size="lg" disabled={busy}
              data-testid="home-import-menu" icon={<Upload size={15} aria-hidden="true" />}>
              {t.home.importLocalTitle}
              <ChevronDown size={13} aria-hidden="true" />
            </Button>
          } />
          <DropdownContent placement="bottom-start" positionerClassName="otv-od-positioner">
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
      </div>

      <HomeTemplates busy={busy} openingCaseId={openingCaseId} onUse={handleOpenFeaturedCase} />
    </div>
  );
}
