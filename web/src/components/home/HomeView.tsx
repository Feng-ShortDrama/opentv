import { use, useMemo, useRef, useState } from 'react';
import { isHostChromeMode } from '../../utils/hostChrome';
import {
  ArrowUp,
  Box,
  FileArchive,
  FolderOpen,
  Plus,
  SquarePen,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { PortalContainer } from '../../productRoot';
import { IconButton } from 'open-design-ui/icon-button';
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from 'open-design-ui/dropdown';
import { useNavigate } from 'react-router';
import { isModelAvailable } from '@shared/model-capabilities';
import { normalizeTrackingModelId } from '@shared/tracking-config';
import { buildWorkspacePath } from '../../router/paths';
import { modelKey } from '../../platform/models';
import { useAgentTextModels } from '../../store/useAgentTextModels';
import { useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { createTrackingEntryId, trackDraftEdited, trackUiClick } from '../../tracking/tracert';
import { needsProviderSetupForAgent } from '../../utils/providerReadiness';
import { useProjectActions } from '../chrome/ProjectActions';
import { SelectDropdown } from '../common/SelectDropdown';
import { FeaturedTemplateWall } from './FeaturedTemplateWall';

export function HomeView() {
  const t = useI18n();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const { busy, setCreating, openingCaseId, setOpeningCaseId, handleQuickNew } = useProjectActions();
  const localAgents = useAppStore((s) => s.localAgents);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const providers = useAppStore((s) => s.providers);
  const bootstrapped = useAppStore((s) => s.bootstrapped);
  const createProject = useAppStore((s) => s.createProject);
  const importing = useAppStore(s => s.jobs.find(j => j.kind === 'import' && !j.finishedAt));
  const importProjectZip = useAppStore((s) => s.importProjectZip);
  const openModal = useAppStore((s) => s.openModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const drafts = useAppStore(s => s.standalone ? undefined : s.preferences);
  const [prompt, updatePrompt] = useState(() => drafts?.get('homeDraft') ?? '');
  const draftIdRef = useRef<string>(createTrackingEntryId());
  const draftTrackedRef = useRef<boolean>(false);
  const composingRef = useRef<boolean>(false);
  const setPrompt = (value: string) => {
    updatePrompt(value);
    drafts?.set('homeDraft', value);
  };
  const markDraftEditedIfNeeded = (value: string) => {
    if (draftTrackedRef.current || composingRef.current) return;
    if (!value.trim()) return;
    draftTrackedRef.current = true;
    trackDraftEdited('home_composer', 'text', {
      page: 'home',
      draft_id: draftIdRef.current,
    });
  };
  const resetDraftTracking = () => {
    draftIdRef.current = createTrackingEntryId();
    draftTrackedRef.current = false;
  };
  const defaultAgent = useAppStore((s) => s.userSettings.defaultAgent?.agentId);
  const [agentChoice, setSelectedAgentId] = useState<string>();
  const selectedAgentId = localAgents.find(a => a.id === (agentChoice ?? defaultAgent) && a.installed)?.id ?? 'opentv-native';
  const [modelChoices, setModelChoices] = useState<Record<string, string>>({});
  const setSelectedModelId = (id: string) => setModelChoices(prev => ({ ...prev, [selectedAgentId]: id }));
  const { textModels, selectedModelId, selectedKey, defaultId: defaultKey, canUseModel } = useAgentTextModels(selectedAgentId, undefined, modelChoices[selectedAgentId], 'session');
  const modelOptions = useMemo(() => {
    const providerNames = new Map(providers.map(p => [p.id, p.name]));
    const agentName = localAgents.find(a => a.id === selectedAgentId)?.label;
    const ids = new Set<string>();
    const duplicates = new Set<string>();
    for (const model of textModels) {
      if (ids.has(model.id)) duplicates.add(model.id);
      ids.add(model.id);
    }
    return textModels.map(m => {
      const key = m.providerId ? modelKey({ id: m.id, providerId: m.providerId }) : m.id;
      const available = isModelAvailable(m);
      // The Cloud catalog supplies a provider label in place of a price.
      const price = m.priceLabel === 'OpenDesign Cloud' ? undefined : m.priceLabel;
      const label = price ? `${m.displayName} (${price})` : m.displayName;
      return {
        // Keep existing search history and picker IDs for unambiguous models.
        key,
        value: duplicates.has(m.id) ? key : m.id,
        shortLabel: m.displayName,
        provider: m.providerId ? providerNames.get(m.providerId) ?? m.providerId : agentName,
        disabled: !available,
        label: available ? label : `${label}${locale === 'zh-CN' ? ' · 不可用' : ' · Unavailable'}`,
      };
    });
  }, [textModels, providers, localAgents, selectedAgentId, locale]);
  const defaultId = modelOptions.find(option => option.key === defaultKey)?.value ?? '';
  const accountKey = accountStatus?.signedIn ? accountStatus.userId || 'cloud' : 'local';
  const noModels = locale === 'zh-CN' ? '暂无可用模型，请在设置中检查模型配置。' : 'No models available. Check model settings.';
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const handleComposerLaunch = async () => {
    const finalPrompt = prompt.trim();
    if (busy || !finalPrompt) return;
    const safeModel = normalizeTrackingModelId(selectedModelId);
    trackUiClick('home_composer', 'launch_prompt', {
      page: 'home',
      option_value: selectedAgentId,
      draft_id: draftIdRef.current,
      ...(safeModel ? { model_id: safeModel } : {}),
    });
    const explicitSettings = agentChoice || modelChoices[selectedAgentId] ? {
      agentId: agentChoice === selectedAgentId ? selectedAgentId : undefined,
      modelId: modelChoices[selectedAgentId] === selectedKey ? selectedModelId : undefined,
    } : undefined;
    const { userSettings } = useAppStore.getState();
    const options = {
      permissionMode: userSettings.permissionMode ?? 'auto',
      reasoning: userSettings.defaultAgent?.reasoning,
    };
    if (needsProviderSetupForAgent(selectedAgentId, accountStatus, providers, bootstrapped)) {
      useAppStore.setState({
        modal: {
          kind: 'provider-setup',
          pendingAction: {
            kind: 'home-launch',
            draft: { content: finalPrompt, mode: 'auto', ...options, explicitSettings },
            agentId: selectedAgentId,
            onAccepted: () => {
              setPrompt('');
              resetDraftTracking();
            },
          },
        },
      });
      return;
    }
    if (!canUseModel()) return;
    if (!selectedModelId) return pushToast(noModels, 'warning');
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
        ...options,
        agentId: selectedAgentId,
        modelId: selectedModelId,
        explicitSettings,
      });
      setPrompt('');
      resetDraftTracking();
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

  return (
    <div className="otv-home-view" data-testid="home-view">
      <h1 className="otv-composer-title" id="home-composer-title">{t.home.composerTitle}</h1>
      <section className="otv-composer-card" aria-labelledby="home-composer-title">
        <textarea
          rows={2}
          aria-label={t.home.composerPlaceholder}
          placeholder={t.home.composerPlaceholder}
          value={prompt}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            composingRef.current = false;
            markDraftEditedIfNeeded(e.currentTarget.value);
          }}
          onChange={(e) => {
            const next = e.target.value;
            setPrompt(next);
            markDraftEditedIfNeeded(next);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleComposerLaunch();
            }
          }}
          data-testid="home-composer-input"
        />
        <div className="otv-composer-controls">
          <div className="otv-composer-settings" role="group" aria-label={t.home.creationSettings}>
            <Dropdown>
              <DropdownTrigger render={
                <IconButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="rounded-full"
                  disabled={busy}
                  title={t.home.importLocalTitle}
                  aria-label={t.home.importLocalTitle}
                  data-testid="home-import-menu"
                  icon={<Plus size={20} strokeWidth={1.8} aria-hidden="true" />}
                />
              } />
              <DropdownContent container={use(PortalContainer)} placement="bottom-start" positionerClassName="otv-od-positioner">
                <DropdownItem
                  data-testid="link-folder-btn"
                  onClick={() => {
                    trackUiClick('project_import', 'link_folder', { page: 'home' });
                    openModal('link-folder');
                  }}
                >
                  <FolderOpen size={15} aria-hidden="true" />{t.home.linkFolder}
                </DropdownItem>
                <DropdownItem
                  data-testid="home-import-zip"
                  disabled={!!importing}
                  onClick={() => {
                    trackUiClick('project_import', 'import_zip', { page: 'home' });
                    zipInputRef.current?.click();
                  }}
                >
                  <FileArchive size={15} aria-hidden="true" />{importing ? `ZIP · ${importing.progress}%` : t.home.importZip}
                </DropdownItem>
              </DropdownContent>
            </Dropdown>
            <input ref={zipInputRef} type="file" accept=".zip,.opentv.zip" hidden
              onChange={(e) => {
                void handleZipChange(e.currentTarget.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
            <SelectDropdown
              size="sm"
              variant="ghost"
              value={selectedAgentId}
              onValueChange={(nextAgent) => {
                setSelectedAgentId(nextAgent);
                trackUiClick('home_composer', 'select_agent', {
                  page: 'home',
                  option_value: nextAgent,
                });
              }}
              ariaLabel="Agent"
              testId="home-agent"
              onOpen={() => void useAppStore.getState().refreshAgents()}
              options={[
                {
                  value: 'opentv-native',
                  label: locale === 'zh-CN' ? 'OpenTV 内置创作 Agent' : 'OpenTV Built-in Agent',
                  shortLabel: 'OpenTV Agent',
                },
                ...localAgents.filter(a => a.installed).map(a => ({
                  value: a.id, label: `${a.label} (${a.version ?? 'CLI'})`, shortLabel: a.label,
                })),
              ]}
            />
            <SelectDropdown
              size="sm"
              variant="ghost"
              icon={<Box size={15} aria-hidden="true" />}
              searchableModel={{ defaultId, historyKey: `opentv.home.models.v1:${accountKey}:${selectedAgentId}` }}
              value={modelOptions.find(option => option.key === selectedKey)?.value ?? ''}
              onValueChange={value => {
                const option = modelOptions.find(item => item.value === value);
                if (option) {
                  setSelectedModelId(option.key);
                  const safeModel = normalizeTrackingModelId(option.value);
                  trackUiClick('home_composer', 'select_model', {
                    page: 'home',
                    ...(safeModel ? { option_value: safeModel } : {}),
                  });
                }
              }}
              ariaLabel={t.home.model}
              placeholder={noModels}
              disabled={!textModels.some(isModelAvailable)}
              testId="home-model"
              options={modelOptions}
            />
          </div>
          <IconButton type="button" variant="primary" size="sm" className="rounded-full"
            disabled={busy || !prompt.trim()} onClick={() => void handleComposerLaunch()}
            title={t.home.composerLaunch} aria-label={t.home.composerLaunch}
            icon={<ArrowUp size={17} strokeWidth={2.2} aria-hidden="true" />}
            data-testid="home-composer-launch"
          />
        </div>
      </section>

      {!use(PortalContainer) && isHostChromeMode() && (
        <div className="otv-home-actions">
          <Button type="button" variant="secondary" size="sm" data-testid="new-canvas-card"
            disabled={busy} onClick={() => {
              trackUiClick('project_create', 'create_blank', { page: 'home', trigger: 'home_quick_new' });
              void handleQuickNew();
            }} icon={<SquarePen size={15} aria-hidden="true" />}>
            {t.app.newProject}
          </Button>
        </div>
      )}

      <FeaturedTemplateWall busy={busy} openingCaseId={openingCaseId} onOpeningChange={setOpeningCaseId} />
    </div>
  );
}
