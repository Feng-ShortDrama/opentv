import { getTranslations } from '@/i18n';
import { trackUiClick } from '@/tracking/tracert';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Bot,
  ChevronDown,
  Download,
  ExternalLink,
  FileCode2,
  Film,
  Layers,
  Minimize2,
  PanelRightClose,
  Play,
  Plus,
  Send,
  ShieldCheck,
  Slash,
  Sparkles,
  Square,
  Trash2,
  Upload,
  User,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AgentChoiceCardResponse,
  AgentFollowUpMode,
  AgentPermissionMode,
} from '@shared/agent-types';
import { defaultAgentId } from '@shared/agent-selection';
import { isAgentAssetPath } from '@shared/agent-import';
import {
  resolveLegacyCanvasId,
  sessionBelongsToCanvas,
  summarizeAgentSession,
} from '@shared/agent-utils';
import type { AgentExecutionMode, AgentExplicitSettings, AgentSession, AssetRef, MentionItem } from '@shared/types';
import { api } from '@/api/client';
import { useAgentTextModels } from '../../store/useAgentTextModels';
import { hasPendingSelection, saveAgentSelection } from '@/store/agentSend';
import { agentDraftKey, canvasKey, useAppStore } from '@/store/useAppStore';
import { AgentModelPicker } from './AgentModelPicker';
import { ExecutionTimeline } from './ExecutionTimeline';
import { FilePreviewModal } from './FilePreviewModal';
import { SessionDrawer } from './SessionDrawer';
import { useReadTaskResults } from './useReadTaskResults';
import './agent-panel.css';
import { Button } from 'open-design-ui/button';
import { isModelAvailable } from '@shared/model-capabilities';
import { hasConfiguredRemoteProvider } from '../../utils/providerReadiness';
import { SelectDropdown } from '../common/SelectDropdown';

type MentionTab = 'node' | 'entity' | 'model' | 'file';

const EMPTY_SESSIONS: AgentSession[] = [];

// Keep the original destination even when an upload finishes after a tab switch.
function useCanvasDraftField<T extends string | MentionItem[] | AssetRef[]>(key: string, initial: T) {
  const [fields, setFields] = useState<Record<string, T>>({});
  const update = (next: React.SetStateAction<T>) => {
    setFields(prev => ({
      ...prev,
      [key]: typeof next === 'function' ? next(prev[key] ?? initial) : next,
    }));
  };
  return [fields[key] ?? initial, update] as const;
}

export const AgentPanel: React.FC = () => {
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeCanvasId = useAppStore((s) => s.activeCanvasId);
  const projects = useAppStore((s) => s.projects);
  const canvas = useAppStore((s) => s.getActiveCanvas());
  const models = useAppStore((s) => s.models);
  const sessions = useAppStore((s) => (activeProjectId ? s.sessions[activeProjectId] ?? EMPTY_SESSIONS : EMPTY_SESSIONS));
  const activeSessionId = useAppStore((s) =>
    activeProjectId && activeCanvasId
      ? s.activeSessionId[canvasKey(activeProjectId, activeCanvasId)] ?? ''
      : '',
  );
  const selectedNodeIds = useAppStore((s) => s.selectedNodeIds);
  const agentDock = useAppStore((s) => s.agentDock);
  const setAgentDock = useAppStore((s) => s.setAgentDock);
  const providers = useAppStore((s) => s.providers);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const setSelectedNodeIds = useAppStore((s) => s.setSelectedNodeIds);
  const uploadAsset = useAppStore((s) => s.uploadAsset);
  const userSettings = useAppStore((s) => s.userSettings);
  const savingPermission = useAppStore((s) => s.savingPermission);
  const updateUserSettings = useAppStore((s) => s.updateUserSettings);
  const agentTasks = useAppStore((s) => s.agentTasks);

  const loadSessions = useAppStore((s) => s.loadSessions);
  const createSession = useAppStore((s) => s.createSession);
  const updateAgentSession = useAppStore((s) => s.updateAgentSession);
  const startAgentTurn = useAppStore((s) => s.startAgentTurn);
  const pushToast = useAppStore((s) => s.pushToast);
  const stopAgentSession = useAppStore((s) => s.stopAgentSession);
  const updateQueuedAgentMessage = useAppStore((s) => s.updateQueuedAgentMessage);
  const deleteQueuedAgentMessage = useAppStore((s) => s.deleteQueuedAgentMessage);
  const sendQueuedAgentMessageNow = useAppStore((s) => s.sendQueuedAgentMessageNow);
  const compactAgentSession = useAppStore((s) => s.compactAgentSession);

  const isZh = locale === 'zh-CN';
  const feedback = getTranslations(locale).agentFeedback;
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const legacyCanvasId = useMemo(
    () => resolveLegacyCanvasId(activeProject?.canvases),
    [activeProject?.canvases],
  );
  const canvasSessions = useMemo(() => {
    if (!activeCanvasId) return EMPTY_SESSIONS;
    return sessions.filter((s) => sessionBelongsToCanvas(s, activeCanvasId, legacyCanvasId));
  }, [sessions, activeCanvasId, legacyCanvasId]);

  const activeSession = useMemo(() => {
    if (!canvasSessions.length) return null;
    return canvasSessions.find((s) => s.id === activeSessionId) ?? canvasSessions[0];
  }, [canvasSessions, activeSessionId]);

  const { markRead, isUnread } = useReadTaskResults();

  const composerKey = agentDraftKey(activeProjectId, activeCanvasId ?? undefined);
  const [input, setInput] = useCanvasDraftField<string>(composerKey, '');
  const [sending, setSending] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [attachments, setAttachments] = useCanvasDraftField<AssetRef[]>(composerKey, []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const draftKey = agentDraftKey(activeProjectId, canvas?.id, activeSession?.id);
  const rejected = useAppStore((s) => s.rejectedTurns[draftKey]);
  const [explicitSelection, setSelection] = useState<{ key: string; values: AgentExplicitSettings }>();
  const choices = explicitSelection?.key === draftKey ? explicitSelection.values : {};
  const setChoices = (values: AgentExplicitSettings) => setSelection({ key: draftKey, values });
  const [mentions, setMentions] = useCanvasDraftField<MentionItem[]>(composerKey, []);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionTab, setMentionTab] = useState<MentionTab>('node');
  const [slashOpen, setSlashOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [followUpMode, setFollowUpMode] = useState<AgentFollowUpMode>('queue');
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null);
  const [editingQueueText, setEditingQueueText] = useState('');
  const [draftMode, setDraftMode] = useState<AgentExecutionMode>('auto');

  // Draft agent/model/reasoning before a session exists
  const defaultReasoning = userSettings.defaultAgent?.reasoning;

  const rawActiveId = activeSession?.agentId ?? defaultAgentId(userSettings.defaultAgent?.agentId);
  const currentAgentId =
    rawActiveId === 'builtin' || rawActiveId === 'native' ? 'opentv-native' : rawActiveId;
  const selection = useAgentTextModels(
    currentAgentId, activeSession?.modelId ?? userSettings.defaultAgent?.modelId, undefined, 'session',
  );
  const { textModels, selectedModelId: currentModelId } = selection;
  const signedIn = useAppStore(s => s.accountStatus?.signedIn);
  const needsSelection = currentAgentId === 'opentv-native' && !!activeSession?.modelId && !currentModelId;
  // A signed-out preset can still be previewed in the picker. Only a
  // currently available model may be submitted with the conversation.
  const previewModelId = needsSelection && !signedIn
    ? textModels.find(m => m.id === activeSession?.modelId && m.providerKind === 'atlascloud')?.id
    : undefined;
  const currentReasoning = activeSession?.reasoning ?? defaultReasoning;
  const currentMode: AgentExecutionMode = activeSession?.mode ?? draftMode;
  const currentPermissionMode: AgentPermissionMode =
    (activeSession ? activeSession.permissionMode : userSettings.permissionMode) ?? 'auto';

  const streamEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeProjectId && activeCanvasId) {
      void loadSessions(activeProjectId, activeCanvasId);
    }
  }, [activeProjectId, activeCanvasId, loadSessions]);

  // Clear transient canvas-scoped composer state when switching canvases or projects
  useEffect(() => {
    setMentionOpen(false);
    setSlashOpen(false);
    setDrawerOpen(false);
    setEditingQueueId(null);
    setEditingQueueText('');
    setDraftMode('auto');
  }, [activeProjectId, activeCanvasId]);

  // Mark active session completed turn as read when viewed
  useEffect(() => {
    if (
      activeSession &&
      agentDock !== 'closed' &&
      activeSession.state !== 'running' &&
      activeSession.lastTurnId
    ) {
      markRead(activeSession.id, activeSession.lastTurnId);
    }
  }, [activeSession, agentDock, markRead]);

  useEffect(() => {
    setSelection((prev) => prev?.key === draftKey ? prev : undefined);
  }, [draftKey]);

  useEffect(() => {
    if (!rejected || sending) return;
    // A first send can create a session and change the draft key before it fails.
    // Restore its settings only when the composer still holds the submitted draft.
    const empty = !input && !mentions.length && !attachments.length;
    const unchanged = input === rejected.content &&
      (mentions === rejected.mentions || (!mentions.length && !rejected.mentions?.length)) &&
      (attachments === rejected.attachments || (!attachments.length && !rejected.attachments?.length));
    if (empty) {
      setInput(rejected.content);
      setMentions(rejected.mentions ?? []);
      setAttachments(rejected.attachments ?? []);
    }
    if (empty || unchanged) {
      setSelection({ key: draftKey, values: rejected.explicitSettings ?? {} });
      if (rejected.followUpMode) setFollowUpMode(rejected.followUpMode);
    }
    useAppStore.setState(({ rejectedTurns }) => {
      const remaining = { ...rejectedTurns };
      delete remaining[draftKey];
      return { rejectedTurns: remaining };
    });
  }, [draftKey, rejected, sending, input, mentions, attachments]);

  // Auto-scroll when messages or turn activity updates
  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [
    activeSession?.messages.length,
    activeSession?.turnActivity?.phase,
    activeSession?.state,
  ]);

  // Dismiss mention/slash popovers on outside click or Escape
  useEffect(() => {
    if (!mentionOpen && !slashOpen && !drawerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (composerRef.current && !composerRef.current.contains(e.target as Node)) {
        setMentionOpen(false);
        setSlashOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMentionOpen(false);
        setSlashOpen(false);
        setDrawerOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [mentionOpen, slashOpen, drawerOpen]);

  const unreadCount = useMemo(() => {
    const curProjectTasks = sessions.map((s) => summarizeAgentSession(s, activeProject?.name));
    const allMap = new Map<string, ReturnType<typeof summarizeAgentSession>>();
    for (const t of agentTasks) allMap.set(t.id, t);
    for (const t of curProjectTasks) allMap.set(t.id, t);
    let count = 0;
    for (const t of allMap.values()) {
      if (isUnread(t)) count += 1;
    }
    return count;
  }, [sessions, agentTasks, activeProject?.name, isUnread]);

  const mentionCandidates = useMemo<Record<MentionTab, MentionItem[]>>(() => {
    const nodes = (canvas?.nodes ?? []).map<MentionItem>((n) => ({
      kind: 'node',
      id: n.id,
      label: n.data.label,
      sublabel: n.type,
      value: `@node:${n.id}`,
      nodeType: n.type,
    }));

    const entities = (activeProject?.entities ?? []).map<MentionItem>((e) => ({
      kind: 'entity',
      id: e.id,
      label: e.name,
      sublabel: e.kind,
      value: `@entity:${e.id}`,
    }));

    const topModels = models.filter(isModelAvailable).slice(0, 20).map<MentionItem>((m) => ({
      kind: 'model',
      id: m.id,
      label: m.displayName,
      sublabel: `${m.modality} · ${m.priceLabel || m.costTier}`,
      value: `@model:${m.id}`,
      modality: m.modality,
    }));

    const fileList: MentionItem[] = [
      {
        kind: 'file',
        id: 'project.json',
        label: 'project.json',
        sublabel: isZh ? '项目配置与设定集' : 'Project metadata',
        value: 'project.json',
        relativePath: 'project.json',
      },
    ];
    for (const c of activeProject?.canvases ?? []) {
      fileList.push({
        kind: 'file',
        id: c.file,
        label: c.name || c.file,
        sublabel: c.file,
        value: c.file,
        relativePath: c.file,
      });
    }

    return { node: nodes, entity: entities, model: topModels, file: fileList };
  }, [canvas?.nodes, activeProject, models, isZh]);

  const slashCommands = useMemo(
    () => [
      {
        cmd: '/plan',
        label: isZh ? '/plan 切换方案规划模式' : '/plan Switch to Plan mode',
        action: 'mode:plan',
      },
      {
        cmd: '/compact',
        label: isZh ? '/compact 压缩当前会话上下文' : '/compact Summarize & compact context',
        action: 'compact',
      },
      {
        cmd: '/export',
        label: isZh ? '/export 导出 Markdown 剧本与记录' : '/export Download Markdown transcript',
        action: 'export',
      },
      {
        cmd: '/story',
        label: isZh ? '/story 创建古风短剧分镜工作流' : '/story Create short-drama workflow',
        text: isZh
          ? '为我策划一部 4 个镜头的古风短剧分镜，抽取主角与场景设定并搭建完整画布。'
          : 'Plan a 4-shot drama storyboard, extract character/scene entities, and build the canvas workflow.',
      },
      {
        cmd: '/storyboard',
        label: isZh ? '/storyboard 根据画布节点生成动态分镜' : '/storyboard Build visual storyboard from nodes',
        text: isZh
          ? '检查当前画布节点与人物设定，补全缺失分镜生图、生视频和配音剪辑链路。'
          : 'Inspect existing canvas nodes and characters, then wire missing image, video, audio, and editor nodes.',
      },
    ],
    [isZh],
  );

  const selectedNodes = (canvas?.nodes ?? []).filter(n => selectedNodeIds.includes(n.id));
  const mediaSources = providers
    .filter(provider => provider.kind !== 'openai-compatible' ||
      models.some(model => model.providerId === provider.id && model.modality !== 'text' && isModelAvailable(model)))
    .map(provider => {
      const ready = provider.enabled && (provider.kind === 'opendesign-account'
        ? accountStatus?.signedIn
        : provider.kind === 'local-video' || hasConfiguredRemoteProvider(null, [provider]));
      return {
        value: provider.id,
        label: ready ? provider.name : provider.name + (isZh ? ' · 未配置' : ' · Not configured'),
        disabled: !ready,
      };
    });

  const changeSession = async (patch: {
    mode?: AgentExecutionMode;
    permissionMode?: AgentPermissionMode;
  }) => {
    if (!activeProjectId || !activeCanvasId || updating || sending) return;
    const values = { ...choices };
    if (patch.mode) {
      values.mode = patch.mode;
      if (values.executionScope === 'all') delete values.executionScope;
    }
    if (!activeSession) {
      if (patch.mode) setDraftMode(patch.mode);
      if (patch.permissionMode) void updateUserSettings({ permissionMode: patch.permissionMode });
      setChoices(values);
      return;
    }
    setUpdating(true);
    try {
      const session = await updateAgentSession(activeProjectId, activeSession.id, patch);
      if (session) setChoices(values);
    } finally {
      setUpdating(false);
    }
  };

  const handleUploadAttachment = async (files: FileList | null) => {
    if (!files?.length || !activeProjectId) return;
    setUpdating(true);
    try {
      for (const file of Array.from(files)) {
        const uploaded = await uploadAsset(activeProjectId, file);
        setAttachments((prev) => [...prev, uploaded]);
      }
      setMentionOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleModelPickerSelect = async (next: {
    agentId: string;
    modelId: string;
    reasoning?: string;
  }) => {
    if (!activeProjectId || !activeCanvasId) return;
    await saveAgentSelection(activeProjectId, activeCanvasId, activeSession?.id, next, async id => {
      const session = id
        ? await updateAgentSession(activeProjectId, id, { ...next, reasoning: next.reasoning ?? '' })
        : await createSession(activeProjectId, { ...next, mode: currentMode, permissionMode: currentPermissionMode, canvasId: activeCanvasId });
      if (session && session.agentId === next.agentId && session.modelId === next.modelId) {
        const key = agentDraftKey(activeProjectId, activeCanvasId, session.id);
        setSelection(prev => ({
          key,
          values: { ...(prev?.key === key ? prev.values : choices), agentId: next.agentId, modelId: next.modelId },
        }));
      }
      return session;
    });
  };

  const handleSendText = async (
    textToSend: string,
    extra?: {
      clearInput?: boolean;
      choiceCardResponse?: AgentChoiceCardResponse;
    },
  ) => {
    if (!textToSend.trim() || !activeProjectId || !activeCanvasId || !canvas || canvas.id !== activeCanvasId || sending || updating) return;
    const pending = hasPendingSelection(canvasKey(activeProjectId, activeCanvasId));
    if (!pending && activeSession && !currentModelId) {
      const signIn = signedIn === false && activeSession?.modelId?.startsWith('opendesign:');
      pushToast(signIn ? feedback.auth : needsSelection ? feedback.model :
        (isZh ? '暂无可用模型，请在设置中检查模型配置。' : 'No models available. Check model settings.'), 'warning');
      return;
    }
    if (!pending && activeSession && !selection.canUseModel()) return;
    if (choices.executionScope === 'selected' && !selectedNodes.length) {
      return pushToast(isZh ? '请先选择本轮允许运行的节点。' : 'Select nodes to allow for this turn.', 'warning');
    }
    if (choices.requiredProviderId && !mediaSources.some(s => s.value === choices.requiredProviderId && !s.disabled)) {
      return pushToast(isZh ? '指定的媒体来源不可用，请重新选择。' : 'The selected media provider is unavailable. Choose another.', 'warning');
    }
    if ((!pending && ((choices.agentId && choices.agentId !== currentAgentId) ||
        (choices.modelId && choices.modelId !== currentModelId))) || (choices.mode && choices.mode !== currentMode)) {
      return pushToast(isZh ? 'Agent、模型或模式已变更，请重新选择后再发送。' : 'Agent, model or mode changed. Choose again before sending.', 'warning');
    }
    const fromComposer = extra?.clearInput !== false;
    const clearDraft = () => {
      setSelection(prev => prev?.key === draftKey ? undefined : prev);
      if (!fromComposer) return;
      setInput(value => value === textToSend ? '' : value);
      setMentions(value => value === mentions ? [] : value);
      setAttachments(value => value === attachments ? [] : value);
      setMentionOpen(false);
      setSlashOpen(false);
    };
    setSending(true);
    setSelection(undefined);
    try {
      const accepted = await startAgentTurn(activeProjectId, activeSession?.id, {
        canvasId: activeCanvasId,
        content: textToSend,
        reasoning: currentReasoning,
        mode: currentMode,
        permissionMode: currentPermissionMode,
        followUpMode,
        mentions: fromComposer ? mentions : [],
        attachments: fromComposer ? attachments : [],
        selectedNodeIds,
        explicitSettings: Object.values(choices).some(Boolean) ? choices : undefined,
        choiceCardResponse: extra?.choiceCardResponse,
      }, { implicitModelId: currentModelId, onSetupAccepted: clearDraft });
      if (accepted) clearDraft();
    } finally {
      setSending(false);
    }
  };

  const attachFiles = async (files: File[]) => {
    if (!activeProjectId) return;
    const store = useAppStore.getState();
    for (const file of files) {
      if (!isAgentAssetPath(file.webkitRelativePath || file.name)) {
        store.pushToast(feedback.fileType, 'warning');
        continue;
      }
      try {
        const asset = await store.uploadAsset(activeProjectId, file);
        if (useAppStore.getState().activeProjectId === activeProjectId) {
          setInput(prev => [prev.trim(), asset.relativePath].filter(Boolean).join(' ') + ' ');
        }
      } catch {
        store.pushToast(feedback.importFailed, 'error');
      }
    }
  };

  const addMention = (item: MentionItem) => {
    if (!mentions.some((m) => m.kind === item.kind && m.id === item.id)) {
      setMentions((prev) => [...prev, item]);
    }
    const token = item.kind === 'file' ? `@file:${item.label} ` : `${item.value} `;
    setInput((prev) => (prev.endsWith('@') ? `${prev.slice(0, -1)}${token}` : `${prev}${prev ? ' ' : ''}${token}`));
    setMentionOpen(false);
  };

  const applySlashCommand = async (cmd: (typeof slashCommands)[number]) => {
    setSlashOpen(false);
    if (cmd.action === 'mode:plan') {
      await changeSession({ mode: 'plan' });
      setInput('');
      return;
    }
    if (cmd.action === 'compact' && activeProjectId && activeSession) {
      await compactAgentSession(activeProjectId, activeSession.id);
      setInput('');
      return;
    }
    if (cmd.action === 'export' && activeProjectId && activeSession) {
      window.open(api.getAgentSessionExportUrl(activeProjectId, activeSession.id), '_blank');
      setInput('');
      return;
    }
    if (cmd.text) {
      setInput(cmd.text);
    }
  };

  if (!activeProjectId) return null;

  if (agentDock === 'closed') {
    return (
      <Button
        variant="primary"
        size="sm"
        type="button"
        className="otv-agent-reopen-pill"
        onClick={() => setAgentDock('sidebar')}
        title={isZh ? '打开 Agent 导演助手' : 'Open Super Agent'}
      >
        <Sparkles size={15} />
        <span>Agent</span>
        {unreadCount > 0 && <span className="otv-unread-badge">{unreadCount}</span>}
      </Button>
    );
  }

  const isRunning = activeSession?.state === 'running';
  const queuedMessages = activeSession?.queuedMessages ?? [];
  const panelClass = agentDock === 'floating' ? 'otv-agent-floating' : 'otv-agent-sidebar';

  const starterPrompts = isZh
    ? [
        {
          icon: <Film size={14} />,
          title: '古风奇幻短片工作流',
          prompt: '策划一个 16:9 赛博古风短片《赛博长安》，生成剧本、人物设定、分镜首帧图、5秒视频及配音剪辑节点。',
        },
        {
          icon: <User size={14} />,
          title: '抽离并锁定角色资产',
          prompt: '分析当前项目中的人物与场景，提取核心视觉描述为角色与场景设定卡，确保多镜头一致。',
        },
        {
          icon: <Wand2 size={14} />,
          title: '智能补全并运行画布',
          prompt: '检查当前画布缺失的下游节点与提示词，补全连线并在确认方案后启动工作流。',
        },
      ]
    : [
        {
          icon: <Film size={14} />,
          title: 'Short Drama Workflow',
          prompt: 'Plan a 16:9 cyberpunk ancient drama workflow with script, character bible, storyboard keyframes, video clips, and voiceover.',
        },
        {
          icon: <User size={14} />,
          title: 'Save Character & Scene Sheets',
          prompt: 'Review the project and create reusable character and scene cards for consistent shot generation.',
        },
        {
          icon: <Wand2 size={14} />,
          title: 'Complete & Run Workflow',
          prompt: 'Inspect current nodes, connect missing media pipelines, and propose next steps.',
        },
      ];

  return (
    <aside className={panelClass} aria-label="OpenTV Agent" data-testid="agent-panel">
      {/* Header */}
      <div className="otv-agent-header">
        <div className="otv-agent-header-row">
          <Button variant="plain"
            type="button"
            className="otv-session-trigger-btn"
            data-testid="agent-session-trigger"
            onClick={() => setDrawerOpen((v) => !v)}
            title={isZh ? '切换会话 / 查看全部任务' : 'Switch session / All tasks'}
          >
            {isRunning ? (
              <span className="otv-state-dot is-running" />
            ) : unreadCount > 0 ? (
              <span className="otv-unread-badge">{unreadCount}</span>
            ) : (
              <Bot size={13} className="otv-picker-icon" />
            )}
            <span className="otv-truncate">
              {activeSession?.title || (isZh ? '新导演对话' : 'New Session')}
            </span>
            <ChevronDown size={12} />
          </Button>

          <div className="otv-session-head-btns">
            <Button variant="plain"
              type="button"
              className="otv-icon-action"
              onClick={() =>
                selection.canUseModel() && void createSession(activeProjectId, {
                  agentId: currentAgentId,
                  modelId: currentModelId,
                  reasoning: currentReasoning,
                  mode: currentMode,
                  permissionMode: currentPermissionMode,
                  canvasId: activeCanvasId ?? undefined,
                })
              }
              title={isZh ? '新建会话' : 'New session'}
            >
              <Plus size={14} />
            </Button>
            {activeSession && activeSession.messages.length > 0 && (
              <>
                <Button variant="plain"
                  type="button"
                  className="otv-icon-action"
                  onClick={() => void compactAgentSession(activeProjectId, activeSession.id)}
                  title={isZh ? '压缩上下文' : 'Compact context'}
                >
                  <Minimize2 size={13} />
                </Button>
                <a
                  className="otv-icon-action"
                  href={api.getAgentSessionExportUrl(activeProjectId, activeSession.id)}
                  download={`session-${activeSession.id}.md`}
                  title={isZh ? '导出 Markdown' : 'Export Markdown'}
                >
                  <Download size={13} />
                </a>
              </>
            )}
            <Button variant="plain"
              type="button"
              className="otv-icon-action"
              onClick={() => setAgentDock(agentDock === 'floating' ? 'sidebar' : 'floating')}
              title={agentDock === 'floating' ? (isZh ? '停靠右侧栏' : 'Dock Sidebar') : isZh ? '浮动窗口' : 'Float Window'}
            >
              <ExternalLink size={13} />
            </Button>
            <Button variant="plain"
              type="button"
              className="otv-icon-action"
              onClick={() => setAgentDock('closed')}
              title={isZh ? '收起面板' : 'Collapse'}
            >
              <PanelRightClose size={14} />
            </Button>
          </div>
        </div>

        <SessionDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          activeProjectId={activeProjectId}
          activeCanvasId={activeCanvasId}
          activeSessionId={activeSession?.id || ''}
          isZh={isZh}
          isUnread={isUnread}
        />
      </div>

      {/* Main timeline or empty state */}
      <div className="otv-agent-stream">
        {!activeSession || (activeSession.messages.length === 0 && activeSession.errorCode !== 'QUEUE_BLOCKED') ? (
          <div className="otv-agent-empty" data-testid="agent-empty-state">
            <div className="otv-agent-hero-icon">
              <Sparkles size={20} />
            </div>
            <div style={{ fontSize: 'var(--od-text-md)', fontWeight: 600, color: 'var(--otv-text-1)' }}>
              {isZh ? 'OpenTV Super Agent 导演台' : 'OpenTV Super Agent'}
            </div>
            <div style={{ fontSize: 'var(--od-text-sm)', color: 'var(--otv-text-2)', lineHeight: 1.5 }}>
              {isZh
                ? '可调用本地 CLI 与原生工作流工具：剧本策划、@人物资产锁定、节点搭建与成片合成。'
                : 'Orchestrates canvas DAGs, @character bible entities, and local CLIs.'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-6)', width: '100%', marginTop: 'var(--od-space-6)' }}>
              {starterPrompts.map((p, idx) => (
                <Button variant="plain"
                  key={idx}
                  type="button"
                  className="otv-agent-prompt-card"
                  onClick={() => {
                    trackUiClick('agent_panel', 'starter_prompt', {
                      option_value: currentMode,
                      ...(activeProjectId ? { work_id: activeProjectId } : {}),
                      ...(activeSession?.id ? { chat_id: activeSession.id } : {}),
                    });
                    void handleSendText(p.prompt, { clearInput: false });
                  }}
                >
                  <span style={{ color: 'var(--otv-accent-text)', marginTop: 'var(--od-space-2)' }}>{p.icon}</span>
                  <div>
                    <div style={{ fontSize: 'var(--od-text-sm)', fontWeight: 600, color: 'var(--otv-text-1)' }}>
                      {p.title}
                    </div>
                    <div style={{ fontSize: 'var(--od-text-xs)', color: 'var(--otv-text-3)', marginTop: 'var(--od-space-2)' }}>
                      {p.prompt}
                    </div>
                  </div>
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <ExecutionTimeline
            session={activeSession}
            isZh={isZh}
            onChoiceSubmit={(summaryText, choiceCardResponse) =>
              void handleSendText(summaryText, { clearInput: false, choiceCardResponse })
            }
            onContinueTurn={(promptText) =>
              void handleSendText(promptText, { clearInput: false })
            }
          />
        )}
        <div ref={streamEndRef} />
      </div>

      {/* Composer */}
      <div ref={composerRef} className="otv-agent-composer">
        {/* Queued follow-ups tray */}
        {(queuedMessages.length > 0 || isRunning) && activeSession && (
          <div className="otv-queue-tray">
            <div className="otv-queue-header">
              <span>
                {queuedMessages.length > 0
                  ? isZh ? `排队跟进消息 (${queuedMessages.length})` : `Queued (${queuedMessages.length})`
                  : isZh ? '运行中追加消息策略' : 'Follow-up while running'}
              </span>
              <div className="otv-queue-mode-toggle">
                <Button variant="plain"
                  type="button"
                  className={`otv-scope-tab ${followUpMode === 'steer' ? 'is-active' : ''}`}
                  onClick={() => setFollowUpMode('steer')}
                >
                  {isZh ? '即时插话' : 'Steer'}
                </Button>
                <Button variant="plain"
                  type="button"
                  className={`otv-scope-tab ${followUpMode === 'queue' ? 'is-active' : ''}`}
                  onClick={() => setFollowUpMode('queue')}
                >
                  {isZh ? '排队等待' : 'Queue'}
                </Button>
              </div>
            </div>

            {queuedMessages.map((q) => (
              <div key={q.id} className="otv-queue-item">
                {editingQueueId === q.id ? (
                  <input
                    type="text"
                    className="otv-session-rename-input"
                    value={editingQueueText}
                    autoFocus
                    onChange={(e) => setEditingQueueText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        void updateQueuedAgentMessage(activeProjectId, activeSession.id, q.id, editingQueueText);
                        setEditingQueueId(null);
                      }
                      if (e.key === 'Escape') setEditingQueueId(null);
                    }}
                    onBlur={() => {
                      void updateQueuedAgentMessage(activeProjectId, activeSession.id, q.id, editingQueueText);
                      setEditingQueueId(null);
                    }}
                  />
                ) : (
                  <span
                    className="otv-queue-text otv-truncate"
                    onClick={() => {
                      setEditingQueueId(q.id);
                      setEditingQueueText(q.content);
                    }}
                    title={q.content}
                  >
                    {q.content}
                  </span>
                )}
                <div className="otv-queue-actions">
                  <Button variant="plain"
                    type="button"
                    className="otv-icon-action"
                    onClick={() => void sendQueuedAgentMessageNow(activeProjectId, activeSession.id, q.id)}
                    title={isZh ? '立即发送（打断当前步骤）' : 'Send now'}
                  >
                    <Play size={11} />
                  </Button>
                  <Button variant="plain"
                    type="button"
                    className="otv-icon-action is-danger"
                    onClick={() => void deleteQueuedAgentMessage(activeProjectId, activeSession.id, q.id)}
                    title={isZh ? '删除' : 'Remove'}
                  >
                    <Trash2 size={11} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* @ Mention popover */}
        {mentionOpen && (
          <div className="otv-mention-popover">
            <div className="otv-mention-tabs">
              {(
                [
                  { id: 'node', label: isZh ? '节点' : 'Nodes' },
                  { id: 'entity', label: isZh ? '人物/场景' : 'Characters' },
                  { id: 'model', label: isZh ? '模型' : 'Models' },
                  { id: 'file', label: isZh ? '文件' : 'Files' },
                ] as const
              ).map((tab) => (
                <Button variant="plain"
                  key={tab.id}
                  type="button"
                  className={`otv-mention-tab ${mentionTab === tab.id ? 'is-active' : ''}`}
                  onClick={() => setMentionTab(tab.id)}
                >
                  {tab.label}
                </Button>
              ))}
            </div>
            <div style={{ maxHeight: 200, overflowY: 'auto', padding: 'var(--od-space-4)' }}>
              {mentionTab === 'file' && (
                <>
                  <input ref={fileInputRef} type="file" multiple hidden
                    onChange={(e) => void handleUploadAttachment(e.target.files)} />
                  <Button type="button" variant="plain" className="otv-picker-row"
                    disabled={sending || updating} onClick={() => fileInputRef.current?.click()}>
                    <Upload size={13} /> {isZh ? '上传本地文件/剧本' : 'Upload file'}
                  </Button>
                </>
              )}
              {mentionCandidates[mentionTab].length === 0 ? (
                <div style={{ padding: 'var(--od-space-12)', fontSize: 'var(--od-text-xs)', color: 'var(--otv-text-3)', textAlign: 'center' }}>
                  {isZh ? '暂无可引用项' : 'No items'}
                </div>
              ) : (
                mentionCandidates[mentionTab].map((item) => (
                  <Button variant="plain"
                    key={`${item.kind}:${item.id}`}
                    type="button"
                    className="otv-picker-row"
                    style={{ width: '100%' }}
                    onClick={() => addMention(item)}
                  >
                    <span className="otv-truncate">{item.label}</span>
                    {item.sublabel && (
                      <span style={{ fontSize: 'var(--od-text-xs)', color: 'var(--otv-text-3)', flexShrink: 0 }}>
                        {item.sublabel}
                      </span>
                    )}
                  </Button>
                ))
              )}
            </div>
          </div>
        )}

        {/* Slash command popover */}
        {slashOpen && (
          <div className="otv-mention-popover" style={{ padding: 'var(--od-space-6)' }}>
            {slashCommands.map((cmd) => (
              <Button variant="plain"
                key={cmd.cmd}
                type="button"
                className="otv-picker-row"
                style={{ width: '100%' }}
                onClick={() => void applySlashCommand(cmd)}
              >
                <span className="otv-truncate">{cmd.label}</span>
              </Button>
            ))}
          </div>
        )}

        {/* Selected mentions + selected canvas nodes */}
        {(mentions.length > 0 || selectedNodes.length > 0 || attachments.length > 0) && (
          <div className="otv-agent-chips-row">
            {selectedNodes.length > 0 && (
              <span className="otv-user-mention-tag">
                {isZh ? `已选中 ${selectedNodes.length} 个画布节点` : `${selectedNodes.length} nodes selected`}
              </span>
            )}
            {selectedNodes.map(n => (
              <span key={n.id} className="otv-user-mention-tag">
                <Layers size={10} />
                <span>{n.data.label}</span>
                <Button variant="plain" type="button" className="otv-icon-action"
                  aria-label={isZh ? '移除节点引用' : 'Detach node'}
                  onClick={() => setSelectedNodeIds(selectedNodeIds.filter(id => id !== n.id))}>
                  <X size={10} />
                </Button>
              </span>
            ))}
            {attachments.map((att, idx) => (
              <span key={att.relativePath + idx} className="otv-user-mention-tag">
                <span>{att.name}</span>
                <Button variant="plain" type="button" className="otv-icon-action"
                  aria-label={isZh ? '移除附件' : 'Remove attachment'}
                  onClick={() => setAttachments(prev => prev.filter((_, i) => i !== idx))}>
                  <X size={10} />
                </Button>
              </span>
            ))}
            {mentions.map((m) => (
              <span key={`${m.kind}:${m.id}`} className="otv-user-mention-tag">
                {m.kind === 'entity' ? (
                  <User size={10} style={{ marginRight: 'var(--od-space-2)', verticalAlign: 'middle' }} />
                ) : m.kind === 'file' ? (
                  <FileCode2 size={10} style={{ marginRight: 'var(--od-space-2)', verticalAlign: 'middle' }} />
                ) : null}
                <span>@{m.label}</span>
                <Button variant="plain"
                  type="button"
                  style={{ border: 0, background: 'transparent', color: 'inherit', marginLeft: 'var(--od-space-4)', cursor: 'pointer', padding: 0 }}
                  aria-label={isZh ? '移除引用' : 'Remove reference'}
                  onClick={() => setMentions((prev) => prev.filter((x) => !(x.kind === m.kind && x.id === m.id)))}
                >
                  <X size={10} />
                </Button>
              </span>
            ))}
          </div>
        )}

        <div className="otv-agent-header-row">
          <SelectDropdown
            size="sm"
            placement="top-start"
            style={{ flex: '1 1 0', minWidth: 0 }}
            testId="agent-scope"
            value={choices.executionScope ?? ''}
            disabled={currentMode === 'plan' || sending || updating}
            ariaLabel={isZh ? '本轮运行范围' : 'Execution scope for this turn'}
            options={[
              { value: '', label: isZh ? '按任务指定节点' : 'Task-specific nodes' },
              { value: 'selected', label: isZh ? '仅限选中节点' : 'Selected nodes only', disabled: !selectedNodes.length },
              { value: 'all', label: isZh ? '本轮允许整图运行（可能产生费用）' : 'Allow full workflow this turn (may incur charges)', shortLabel: isZh ? '本轮允许整图' : 'Allow all this turn', disabled: currentMode !== 'auto' },
            ]}
            onValueChange={(value) => setChoices({ ...choices, executionScope: value === 'all' || value === 'selected' ? value : undefined })}
          />
          <SelectDropdown
            size="sm"
            placement="top-end"
            style={{ flex: '1 1 0', minWidth: 0 }}
            testId="agent-media-source"
            value={choices.requiredProviderId ?? ''}
            disabled={sending || updating}
            ariaLabel={isZh ? '本轮媒体来源' : 'Media provider for this turn'}
            options={[{ value: '', label: isZh ? '媒体来源 · 默认' : 'Default media provider' }, ...mediaSources]}
            onValueChange={(value) => setChoices({ ...choices, requiredProviderId: value || undefined })}
          />
        </div>

        <div className="otv-agent-composer-box">
          <textarea
            onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
            onDrop={e => {
              if (!e.dataTransfer.files.length) return;
              e.stopPropagation();
              e.preventDefault();
              void attachFiles(Array.from(e.dataTransfer.files));
            }}
            onPaste={e => {
              if (!e.clipboardData.files.length) return;
              e.preventDefault();
              void attachFiles(Array.from(e.clipboardData.files));
            }}
            rows={2}
            value={input}
            onChange={(e) => {
              const val = e.target.value;
              setInput(val);
              if (val.endsWith('@')) {
                setMentionOpen(true);
                setSlashOpen(false);
              } else if (val === '/') {
                setSlashOpen(true);
                setMentionOpen(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (input.trim()) {
                  void handleSendText(input);
                }
              }
            }}
            placeholder={
              isZh
                ? '输入 @ 引用节点/人物/模型，/ 快捷指令，发送给导演 Agent...'
                : 'Type @ for nodes/characters/models, / for commands...'
            }
          />

          <div className="otv-agent-composer-toolbar">
            <div className="otv-agent-composer-left">
              <Button variant="plain"
                type="button"
                className="otv-icon-action"
                onClick={() => {
                  setMentionOpen((v) => !v);
                  setSlashOpen(false);
                }}
                title={isZh ? '引用 @节点 / @人物 / @模型' : 'Mention @'}
              >
                <AtSign size={13} />
              </Button>
              <Button variant="plain"
                type="button"
                className="otv-icon-action"
                onClick={() => {
                  setSlashOpen((v) => !v);
                  setMentionOpen(false);
                }}
                title={isZh ? '快捷指令 /' : 'Slash commands'}
              >
                <Slash size={13} />
              </Button>
              <AgentModelPicker
                agentId={currentAgentId}
                modelId={previewModelId ?? currentModelId}
                emptyLabel={needsSelection ? feedback.chooseModel : undefined}
                reasoning={currentReasoning}
                align="end"
                compact
                isZh={isZh}
                disabled={sending || updating}
                onSelect={handleModelPickerSelect}
              />
            </div>

            <div className="otv-agent-composer-right">
              <select
                className="otv-composer-ctrl-select"
                data-testid="agent-composer-mode"
                disabled={updating || sending}
                value={currentMode}
                onChange={(e) => {
                  const nextMode = e.target.value as AgentExecutionMode;
                  trackUiClick('agent_panel', 'switch_agent_mode', {
                    option_value: nextMode,
                    ...(activeProjectId ? { work_id: activeProjectId } : {}),
                    ...(activeSession?.id ? { chat_id: activeSession.id } : {}),
                  });
                  void changeSession({ mode: nextMode });
                }}
                title={isZh ? '执行策略' : 'Execution Mode'}
              >
                <option value="auto">{isZh ? '自动' : 'Auto'}</option>
                <option value="plan">{isZh ? '规划' : 'Plan'}</option>
                <option value="canvas-only">{isZh ? '画布' : 'Canvas'}</option>
              </select>

              <Button variant="plain"
                type="button"
                disabled={sending || updating || (!activeSession && savingPermission)}
                className={`otv-perm-toggle ${currentPermissionMode === 'on-request' ? 'is-ask' : ''}`}
                onClick={() => {
                  const nextPerm = currentPermissionMode === 'on-request' ? 'auto' : 'on-request';
                  trackUiClick('agent_panel', 'toggle_permission', {
                    option_value: nextPerm,
                    ...(activeProjectId ? { work_id: activeProjectId } : {}),
                    ...(activeSession?.id ? { chat_id: activeSession.id } : {}),
                  });
                  void changeSession({ permissionMode: nextPerm });
                }}
                title={
                  currentPermissionMode === 'on-request'
                    ? feedback.ask
                    : feedback.auto
                }
              >
                <ShieldCheck size={11} />
                <span>
                  {currentPermissionMode === 'on-request'
                    ? isZh ? '确认' : 'Ask'
                    : isZh ? '直行' : 'Auto'}
                </span>
              </Button>

              {isRunning && !input.trim() ? (
                <Button
                  variant="secondary"
                  size="xs"
                  type="button"
                  className="otv-turn-action"
                  onClick={() => {
                    if (!activeSession) return;
                    trackUiClick('agent_panel', 'stop_turn', {
                      option_value: currentMode,
                      ...(activeProjectId ? { work_id: activeProjectId } : {}),
                      chat_id: activeSession.id,
                    });
                    void stopAgentSession(activeProjectId, activeSession.id);
                  }}
                  title={isZh ? '停止当前执行' : 'Stop'}
                >
                  <Square size={12} />
                  <span>{isZh ? '停止' : 'Stop'}</span>
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="xs"
                  type="button"
                  className="otv-btn-primary otv-turn-action"
                  data-testid="agent-composer-send-btn"
                  disabled={!input.trim() || !currentModelId || sending || updating || !canvas}
                  onClick={() => {
                    trackUiClick('agent_panel', 'send_message', {
                      option_value: currentMode,
                      ...(activeProjectId ? { work_id: activeProjectId } : {}),
                      ...(activeSession?.id ? { chat_id: activeSession.id } : {}),
                    });
                    void handleSendText(input);
                  }}
                >
                  <Send size={12} />
                  <span>{isZh ? '发送' : 'Send'}</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      <FilePreviewModal isZh={isZh} />
    </aside>
  );
};
