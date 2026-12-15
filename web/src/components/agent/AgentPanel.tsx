import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  AtSign,
  Bot,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  Plus,
  Send,
  Slash,
  Sparkles,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { isModelAvailable } from '@shared/model-capabilities';
import type { AgentExecutionMode, AgentExplicitSettings, AssetRef, MentionItem } from '@shared/types';
import { agentDraftKey, useAgentTextModels, useAppStore } from '@/store/useAppStore';
import { SelectDropdown } from '../common/SelectDropdown';
import '../canvas/workspace-panels.css';

const QUICK_AGENT_PROMPTS_ZH = [
  {
    title: '读本地剧本生成分镜',
    prompt: '请读取当前项目文件夹与画布上下文，帮我拆解成 3 个电影感 9:16 分镜节点并连接成完整工作流。',
  },
  {
    title: '漫剧角色与分镜生成',
    prompt: '为《赛博长安》国风赛博漫剧创建角色设定节点、3个关键帧（Nano Banana 3）与动态视频节点，并串连到剪辑器。',
  },
  {
    title: '用 H3/HappyWan 低成本生视频',
    prompt: '使用 @h3-developer ($0.015/s) 和 @happywan ($0.045/s) 1/10 成本视频模型构建两条高效生视频节点并运行测试。',
  },
  {
    title: '自动组装短剧并合成成片',
    prompt: '将画布上所有已生成的视频片段与配音音轨连接到 FFmpeg 剪辑器，并直接调用 opentv_stitch_video 合成最终 MP4 成片。',
  },
];

const QUICK_AGENT_PROMPTS_EN = [
  {
    title: 'Read local script & build shots',
    prompt: 'Inspect the local project folder and build a 3-shot 9:16 storyboard DAG workflow on the canvas.',
  },
  {
    title: 'Motion comic character & panels',
    prompt: 'Create a Cyber ChangAn motion comic workflow with character sheet, Nano Banana 3 keyframes, and video clips.',
  },
  {
    title: '1/10-cost H3 / HappyWan video',
    prompt: 'Add video nodes using minimax/h3-developer ($0.015/s) and alibaba/happywan ($0.045/s) for ultra-low-cost clips.',
  },
  {
    title: 'Auto-assemble & stitch MP4',
    prompt: 'Connect all generated video & audio nodes into an Editor node and run opentv_stitch_video to export final MP4.',
  },
];

const SLASH_COMMANDS = [
  { cmd: '/director', label: 'AI 导演拆解分镜', insert: '请作为 AI 导演帮我拆解故事分镜并自动生成节点工作流：' },
  { cmd: '/short-drama', label: '9:16 短剧全流程', insert: '请帮我搭建一套 9:16 竖屏短剧工作流（剧本 -> 关键帧 -> H3 $0.015/s -> TTS -> FFmpeg 合成）：' },
  { cmd: '/comic-drama', label: '国风赛博漫剧全流程', insert: '请帮我搭建国风赛博漫剧工作流（角色设定 -> 漫剧分格 -> 视频动效 -> 旁白 -> 成片）：' },
  { cmd: '/stitch', label: 'FFmpeg 合成成片', insert: '请汇总当前画布的所有视频片段和音频，调用 opentv_stitch_video 导出最终 MP4 成片。' },
];

export const AgentPanel: React.FC = () => {
  const locale = useAppStore((s) => s.locale);
  const isZh = locale === 'zh-CN';
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const agentDock = useAppStore((s) => s.agentDock);
  const setAgentDock = useAppStore((s) => s.setAgentDock);
  const sessionsMap = useAppStore((s) => s.sessions);
  const activeSessionMap = useAppStore((s) => s.activeSessionId);
  const localAgents = useAppStore((s) => s.localAgents);
  const models = useAppStore((s) => s.models);
  const providers = useAppStore((s) => s.providers);
  const accountStatus = useAppStore((s) => s.accountStatus);
  const openSettings = useAppStore((s) => s.openSettings);
  const canvas = useAppStore((s) => s.getActiveCanvas());
  const selectedNodeIds = useAppStore((s) => s.selectedNodeIds);
  const setSelectedNodeIds = useAppStore((s) => s.setSelectedNodeIds);
  const projectAssets = useAppStore((s) => s.projectAssets);
  const createSession = useAppStore((s) => s.createSession);
  const setActiveSession = useAppStore((s) => s.setActiveSession);
  const sendAgentMessage = useAppStore((s) => s.sendAgentMessage);
  const uploadAsset = useAppStore((s) => s.uploadAsset);
  const pushToast = useAppStore((s) => s.pushToast);

  const [input, setInput] = useState('');
  const defaultAgent = useAppStore((s) => s.userSettings.defaultAgent?.agentId);
  const [agentChoice, setSelectedAgentId] = useState<string>();
  const selectedAgentId = localAgents.find(a => a.id === (agentChoice ?? defaultAgent) && a.installed)?.id ?? 'opentv-native';
  const [modelChoices, setModelChoices] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<AgentExplicitSettings>({});
  const { textModels, selectedModelId } = useAgentTextModels(selectedAgentId, modelChoices[selectedAgentId]);
  const noModels = isZh ? '暂无可用模型，请在设置中检查模型配置。' : 'No models available. Check model settings.';
  const [execMode, setExecMode] = useState<AgentExecutionMode>('auto');
  const [mentions, setMentions] = useState<MentionItem[]>([]);
  const [attachments, setAttachments] = useState<AssetRef[]>([]);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [slashOpen, setSlashOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [sending, setSending] = useState(false);

  // Floating drag coordinates
  const [floatPos, setFloatPos] = useState({ x: 0, y: 96 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const streamEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFloatPos({ x: Math.max(24, window.innerWidth - 416), y: 96 });
  }, []);

  useEffect(() => {
    if (configOpen) void useAppStore.getState().refreshAgents();
  }, [configOpen]);

  const sessions = activeProjectId ? sessionsMap[activeProjectId] ?? [] : [];
  const activeSessionId = activeProjectId ? activeSessionMap[activeProjectId] : undefined;
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  const draftKey = agentDraftKey(activeProjectId, canvas?.id, activeSession?.id);
  const rejected = useAppStore((s) => s.rejectedTurns[draftKey]);

  useEffect(() => {
    setSelectedAgentId(activeSession?.agentId);
    setModelChoices(activeSession?.modelId ? { [activeSession.agentId]: activeSession.modelId } : {});
    setExecMode(activeSession?.mode ?? 'auto');
  }, [activeProjectId, activeSession?.id]);

  useEffect(() => {
    setChoices({});
  }, [activeProjectId, activeSession?.id, canvas?.id]);

  useEffect(() => {
    if (!rejected || sending) return;
    // A new draft typed while waiting must not inherit a previous authorization.
    if (!input && !mentions.length && !attachments.length) {
      setInput(rejected.content);
      setMentions(rejected.mentions ?? []);
      setAttachments(rejected.attachments ?? []);
      setChoices(rejected.explicitSettings ?? {});
      if (rejected.agentId) setSelectedAgentId(rejected.agentId);
      if (rejected.agentId && rejected.modelId) setModelChoices({ [rejected.agentId]: rejected.modelId });
      if (rejected.mode) setExecMode(rejected.mode);
    }
    useAppStore.setState(({ rejectedTurns }) => {
      const remaining = { ...rejectedTurns };
      delete remaining[draftKey];
      return { rejectedTurns: remaining };
    });
  }, [draftKey, rejected, sending, input, mentions.length, attachments.length]);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages.length]);

  useEffect(() => {
    if (!mentionOpen && !slashOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMentionOpen(false);
        setSlashOpen(false);
      }
    };
    const onOutsideClick = (e: MouseEvent) => {
      if (composerRef.current && !composerRef.current.contains(e.target as Node)) {
        setMentionOpen(false);
        setSlashOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    window.addEventListener('mousedown', onOutsideClick);
    return () => {
      window.removeEventListener('keydown', onEsc);
      window.removeEventListener('mousedown', onOutsideClick);
    };
  }, [mentionOpen, slashOpen]);

  // Dragging logic for floating mode
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setFloatPos({
        x: Math.min(Math.max(12, dragRef.current.origX + dx), Math.max(12, window.innerWidth - 412)),
        y: Math.min(Math.max(12, dragRef.current.origY + dy), Math.max(12, window.innerHeight - 160)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const nativeModelCheck = useMemo(() => {
    if (selectedAgentId !== 'opentv-native') {
      return { ready: true as const };
    }
    const effectiveModelId = selectedModelId || textModels.find(isModelAvailable)?.id || '';
    if (!effectiveModelId) {
      return {
        ready: false as const,
        modelName: '',
        providerName: accountStatus?.signedIn ? 'OpenDesign' : 'AtlasCloud',
        reason: accountStatus?.signedIn
          ? isZh
            ? '当前 OpenDesign 账号暂无可用文本模型，请前往「设置 → 模型供应商」检查同步状态，或配置其他 BYOK 供应商。'
            : 'No available OpenDesign text models found. Check Model Providers in Settings or configure a BYOK provider.'
          : isZh
            ? '暂无可用文本模型，请登录 OpenDesign 账号或配置供应商 API Key。'
            : 'No available text models. Sign in to OpenDesign or configure a provider API key.',
      };
    }
    const modelObj =
      textModels.find((m) => m.id === effectiveModelId) ??
      models.find((m) => m.id === effectiveModelId);
    if (modelObj && !isModelAvailable(modelObj)) {
      return {
        ready: false as const,
        modelName: modelObj.displayName,
        providerName: modelObj.providerId ?? 'OpenDesign',
        reason: isZh
          ? `当前文本模型「${modelObj.displayName}」暂不可用${modelObj.disabledReason ? `（${modelObj.disabledReason}）` : ''}，请切换其他可用模型。`
          : `Text model "${modelObj.displayName}" is currently unavailable${modelObj.disabledReason ? ` (${modelObj.disabledReason})` : ''}. Switch to another available model.`,
      };
    }
    if (modelObj?.providerKind === 'opendesign-account') {
      if (accountStatus?.signedIn) return { ready: true as const };
      return {
        ready: false as const,
        modelName: modelObj.displayName,
        providerName: 'OpenDesign',
        reason: isZh
          ? `当前文本模型「${modelObj.displayName}」（OpenDesign）需要登录 OpenDesign 账号后才能使用。`
          : `Text model "${modelObj.displayName}" (OpenDesign) requires signing in to OpenDesign first.`,
      };
    }
    const providerId = modelObj?.providerId ?? 'atlascloud';
    const provider = providers.find((p) => p.id === providerId);
    const providerName = provider?.name ?? providerId;
    const modelName = modelObj?.displayName ?? effectiveModelId;

    if (!provider) {
      return { ready: true as const };
    }
    if (provider.kind === 'opendesign-account') {
      if (accountStatus?.signedIn) return { ready: true as const };
      return {
        ready: false as const,
        modelName,
        providerName,
        reason: isZh
          ? `当前文本模型「${modelName}」（供应商：${providerName}）需要登录 OpenDesign 账号后才能使用。`
          : `Text model "${modelName}" (${providerName}) requires signing in to OpenDesign first.`,
      };
    }
    if (provider.kind === 'local-video') {
      return { ready: true as const };
    }
    if (!provider.enabled || !provider.hasApiKey) {
      return {
        ready: false as const,
        modelName,
        providerName,
        reason: isZh
          ? `当前文本模型「${modelName}」（供应商：${providerName}）尚未配置 API Key，请先配置密钥或切换其他可用模型。`
          : `Text model "${modelName}" (${providerName}) has no API key configured. Configure credentials or switch models before sending.`,
      };
    }
    return { ready: true as const };
  }, [
    selectedAgentId,
    selectedModelId,
    textModels,
    models,
    providers,
    accountStatus?.signedIn,
    isZh,
  ]);
  const canvasNodes = canvas?.nodes ?? [];
  const selectedNodes = useMemo(
    () => canvasNodes.filter((n) => selectedNodeIds.includes(n.id)),
    [canvasNodes, selectedNodeIds],
  );
  const assets = activeProjectId ? projectAssets[activeProjectId] ?? [] : [];
  const mediaSources = providers
    .filter((provider) => provider.kind !== 'openai-compatible' ||
      models.some((model) => model.providerId === provider.id && model.modality !== 'text'))
    .map((provider) => {
      const ready = provider.enabled && (provider.kind === 'opendesign-account'
        ? accountStatus?.signedIn
        : provider.kind === 'local-video' || provider.hasApiKey ||
          (provider.kind === 'openai-compatible' && provider.baseUrl));
      return {
        value: provider.id,
        label: ready ? provider.name : provider.name + (isZh ? ' · 未配置' : ' · Not configured'),
        disabled: !ready,
      };
    });

  // Mention autocomplete items: Models (including H3-Highspeed / HappyWan / MAGI-2 / Seedance / Kling) + Nodes + Assets
  const mentionCandidates: MentionItem[] = useMemo(() => {
    const items: MentionItem[] = [];
    for (const m of models) {
      if (!isModelAvailable(m)) continue;
      if (m.modality === 'video' || m.modality === 'image' || m.modality === 'audio' || m.featured) {
        items.push({
          kind: 'model',
          id: m.id,
          label: m.displayName,
          sublabel: m.priceLabel ?? m.id,
          value: m.id,
          modality: m.modality,
        });
      }
    }
    for (const n of canvasNodes) {
      items.push({
        kind: 'node',
        id: n.id,
        label: n.data.label,
        sublabel: n.type,
        value: n.id,
        nodeType: n.type,
      });
    }
    for (const a of assets) {
      items.push({
        kind: 'asset',
        id: a.id,
        label: a.name,
        sublabel: a.relativePath,
        value: a.relativePath,
        relativePath: a.relativePath,
      });
    }
    const q = mentionQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items
      .filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.id.toLowerCase().includes(q) ||
          (it.sublabel ?? '').toLowerCase().includes(q),
      )
      .slice(0, 18);
  }, [models, canvasNodes, assets, mentionQuery]);

  if (agentDock === 'closed') {
    return (
      <Button
        type="button"
        variant="primary"
        size="lg"
        className="otv-agent-reopen-pill"
        icon={<Sparkles size={14} aria-hidden="true" />}
        onClick={() => setAgentDock('sidebar')}
      >
        <span>OpenTV Agent</span>
      </Button>
    );
  }

  const handleInputChange = (val: string) => {
    setInput(val);
    const atMatch = val.match(/@([^\s@]{0,24})$/);
    if (atMatch) {
      setMentionQuery(atMatch[1]);
      setMentionOpen(true);
      setSlashOpen(false);
      return;
    }
    setMentionOpen(false);
    if (val.startsWith('/') && !val.includes(' ')) {
      setSlashOpen(true);
    } else {
      setSlashOpen(false);
    }
  };

  const pickMention = (item: MentionItem) => {
    const cleaned = input.replace(/@([^\s@]{0,24})$/, '');
    const spacer = cleaned && !cleaned.endsWith(' ') ? ' ' : '';
    setInput(`${cleaned}${spacer}@${item.label} `);
    setMentions((prev) => (prev.some((m) => m.id === item.id && m.kind === item.kind) ? prev : [...prev, item]));
    setMentionOpen(false);
    setMentionQuery('');
    textareaRef.current?.focus();
  };

  const handleUploadAttachment = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeProjectId) return;
    try {
      for (const file of Array.from(files)) {
        const uploaded = await uploadAsset(activeProjectId, file);
        setAttachments((prev) => [...prev, uploaded]);
      }
      pushToast(isZh ? '已附加本地文件到对话' : 'Attached file to Agent context', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  };

  const handleSend = async (overrideText?: string) => {
    const text = overrideText ?? input;
    if (!text.trim() || !activeProjectId || !canvas || sending) return;
    if (!selectedModelId) return pushToast(noModels, 'warning');
    if (choices.executionScope === 'selected' && selectedNodes.length === 0) {
      return pushToast(isZh ? '请先选择本轮允许运行的节点。' : 'Select nodes to allow for this turn.', 'warning');
    }
    if (choices.requiredProviderId && !mediaSources.some(s => s.value === choices.requiredProviderId && !s.disabled)) {
      return pushToast(isZh ? '指定的媒体来源不可用，请重新选择。' : 'The selected media provider is unavailable. Choose another.', 'warning');
    }
    if ((choices.agentId && choices.agentId !== selectedAgentId) || (choices.modelId && choices.modelId !== selectedModelId)) {
      setChoices({ ...choices, agentId: undefined, modelId: undefined });
      setConfigOpen(true);
      return pushToast(isZh ? '指定的 Agent 或模型已不可用，请确认后再发送。' : 'Agent or model unavailable. Check the new selection before sending.', 'warning');
    }
    if (selectedAgentId === 'opentv-native' && !nativeModelCheck.ready) {
      pushToast(nativeModelCheck.reason, 'warning');
      return;
    }
    setSending(true);
    try {
      if (!overrideText) setInput('');
      setMentions([]);
      setAttachments([]);
      setChoices({});
      await sendAgentMessage(activeProjectId, activeSession?.id, {
        canvasId: canvas.id,
        content: text,
        agentId: selectedAgentId,
        modelId: selectedModelId,
        mode: execMode,
        explicitSettings: Object.values(choices).some(Boolean) ? choices : undefined,
        mentions,
        attachments,
        selectedNodeIds,
      });
    } finally {
      setSending(false);
    }
  };

  const handleNewSession = async () => {
    if (!activeProjectId) return;
    await createSession(activeProjectId, {
      title: isZh ? `新对话 ${sessions.length + 1}` : `Session ${sessions.length + 1}`,
      agentId: selectedAgentId,
      modelId: selectedModelId || undefined,
      mode: execMode,
    });
  };

  const quickPrompts = isZh ? QUICK_AGENT_PROMPTS_ZH : QUICK_AGENT_PROMPTS_EN;
  const messages = activeSession?.messages ?? [];
  const activeAgentLabel =
    selectedAgentId === 'opentv-native'
      ? isZh
        ? '内置 Agent'
        : 'Native Agent'
      : localAgents.find((a) => a.id === selectedAgentId)?.label ?? selectedAgentId;
  const activeModelLabel =
    textModels.find((m) => m.id === selectedModelId)?.displayName ?? (selectedModelId || noModels);

  const panelClass = agentDock === 'floating' ? 'otv-agent-floating' : 'otv-agent-sidebar';
  const panelStyle: React.CSSProperties | undefined =
    agentDock === 'floating' ? { left: `${floatPos.x}px`, top: `${floatPos.y}px` } : undefined;

  return (
    <aside className={panelClass} style={panelStyle} aria-label="OpenTV Agent">
      {/* Clean Single-Row Header matching LibTV */}
      <div
        className="otv-agent-header"
        style={agentDock === 'floating' ? { cursor: 'grab' } : undefined}
        onMouseDown={(e) => {
          if (agentDock !== 'floating') return;
          const target = e.target as HTMLElement;
          if (target.closest('button, select, input')) return;
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: floatPos.x,
            origY: floatPos.y,
          };
        }}
      >
        <div className="otv-agent-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 auto' }}>
            <SelectDropdown
              variant="ghost"
              size="md"
              style={{
                flex: '1 1 auto',
                minWidth: 0,
                fontWeight: 600,
                paddingLeft: 'var(--od-space-6)',
                paddingRight: 'var(--od-space-6)',
              }}
              value={activeSession?.id ?? ''}
              onValueChange={(val) => {
                if (activeProjectId && val) setActiveSession(activeProjectId, val);
              }}
              ariaLabel={isZh ? '切换对话' : 'Switch session'}
              options={
                sessions.length === 0
                  ? [{ value: '', label: isZh ? '新对话' : 'New Chat' }]
                  : sessions.map((s) => ({ value: s.id, label: s.title }))
              }
            />
            <span className="otv-badge" style={{ height: 20, padding: '0 7px', fontSize: 10.5 }}>
              {isZh ? '本地' : 'Local'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
            <IconButton
              type="button"
              variant="ghost"
              size="md"
              title={isZh ? '新建对话' : 'New Session'}
              aria-label={isZh ? '新建对话' : 'New Session'}
              icon={<Plus size={14} strokeWidth={1.8} aria-hidden="true" />}
              onClick={() => void handleNewSession()}
            />
            <IconButton
              type="button"
              variant="ghost"
              size="md"
              title={isZh ? '切换 Agent / 模型' : 'Agent & Model Settings'}
              aria-label={isZh ? '切换 Agent / 模型' : 'Agent & Model Settings'}
              icon={<Cpu size={14} strokeWidth={1.7} aria-hidden="true" />}
              onClick={() => setConfigOpen((v) => !v)}
            />
            <IconButton
              type="button"
              variant="ghost"
              size="md"
              title={agentDock === 'floating' ? (isZh ? '停靠右侧栏' : 'Dock Sidebar') : isZh ? '浮动窗口' : 'Float Window'}
              aria-label={agentDock === 'floating' ? (isZh ? '停靠右侧栏' : 'Dock Sidebar') : isZh ? '浮动窗口' : 'Float Window'}
              icon={
                agentDock === 'floating' ? (
                  <Minimize2 size={14} strokeWidth={1.7} aria-hidden="true" />
                ) : (
                  <Maximize2 size={14} strokeWidth={1.7} aria-hidden="true" />
                )
              }
              onClick={() => setAgentDock(agentDock === 'floating' ? 'sidebar' : 'floating')}
            />
            <IconButton
              type="button"
              variant="ghost"
              size="md"
              title={isZh ? '收起 Agent 面板' : 'Close Agent Panel'}
              aria-label={isZh ? '收起 Agent 面板' : 'Close Agent Panel'}
              icon={
                agentDock === 'floating' ? (
                  <X size={14} strokeWidth={1.7} aria-hidden="true" />
                ) : (
                  <PanelRightClose size={14} strokeWidth={1.7} aria-hidden="true" />
                )
              }
              onClick={() => setAgentDock('closed')}
            />
          </div>
        </div>

        {configOpen && (
          <div className="otv-agent-header-row" style={{ paddingTop: 4 }}>
            <SelectDropdown
              size="md"
              style={{ flex: '1 1 0', fontSize: 'var(--od-text-sm)' }}
              value={selectedAgentId}
              onValueChange={(agentId) => {
                setSelectedAgentId(agentId);
                setChoices({ ...choices, agentId, modelId: undefined });
              }}
              ariaLabel={isZh ? '选择 Agent' : 'Select Agent'}
              options={[
                {
                  value: 'opentv-native',
                  label: isZh ? 'OpenTV 内置 Agent' : 'OpenTV Native Agent',
                },
                ...localAgents.map((a) => ({
                  value: a.id,
                  label: a.installed ? a.label : `${a.label} ${isZh ? '(未安装)' : '(Not Installed)'}`,
                  disabled: !a.installed,
                })),
              ]}
            />

            <SelectDropdown
              size="md"
              placement="bottom-end"
              style={{ flex: '1 1 0', fontSize: 'var(--od-text-sm)' }}
              disabled={!textModels.some(isModelAvailable)}
              placeholder={noModels}
              searchableModel
              testId="agent-model"
              value={selectedModelId}
              onValueChange={(modelId) => {
                setModelChoices({ ...modelChoices, [selectedAgentId]: modelId });
                setChoices({ ...choices, modelId });
              }}
              ariaLabel={isZh ? '选择 Agent 模型' : 'Select Agent Model'}
              options={textModels.map((m) => {
                const available = isModelAvailable(m);
                const baseLabel =
                  m.providerKind === 'opendesign-account' ? m.displayName + ' (OpenDesign)' : m.displayName;
                return {
                  value: m.id,
                  disabled: !available,
                  label: available ? baseLabel : `${baseLabel}${isZh ? ' · 不可用' : ' · Unavailable'}`,
                };
              })}
            />
          </div>
        )}
      </div>

      {/* Message Stream or Empty State */}
      <div className="otv-agent-stream">
        {messages.length === 0 ? (
          <div className="otv-agent-empty">
            <div className="otv-agent-hero-icon">
              <Bot size={24} />
            </div>
            <div style={{ fontSize: 14, fontWeight: 600, maxWidth: 260 }}>
              {isZh ? '让创作 Agent 直接操控画布与本地项目' : 'Let Creative Agents Orchestrate Your Canvas & Folder'}
            </div>
            <div className="otv-subtle" style={{ fontSize: 12, maxWidth: 280 }}>
              {isZh
                ? '输入需求或 @模型 / @节点 / @资产，内置或本地 CLI Agent 将自动搭建并运行分镜工作流。'
                : 'Describe a short drama or @mention models, nodes, and local files.'}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, width: '100%', marginTop: 4 }}>
              {quickPrompts.map((qp) => (
                <Button
                  key={qp.title}
                  type="button"
                  variant="plain"
                  className="otv-agent-prompt-card"
                  onClick={() => void handleSend(qp.prompt)}
                >
                  <span>{qp.title}</span>
                  <ArrowRight size={13} className="otv-subtle" style={{ flexShrink: 0 }} aria-hidden="true" />
                </Button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="otv-msg-user">
                {msg.content}
              </div>
            ) : (
              <div key={msg.id} className="otv-msg-assistant">
                {msg.toolCalls && msg.toolCalls.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {msg.toolCalls.map((tc) => (
                      <details key={tc.id} className="otv-tool-chip">
                        <summary>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {tc.status === 'running' ? (
                              <Loader2 size={12} className="otv-spin" />
                            ) : tc.status === 'error' ? (
                              <AlertCircle size={12} style={{ color: 'var(--otv-danger)' }} />
                            ) : (
                              <CheckCircle2 size={12} style={{ color: 'var(--otv-success)' }} />
                            )}
                            <code>{tc.name}</code>
                          </span>
                          <ChevronDown size={12} className="otv-subtle" />
                        </summary>
                        <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <pre className="otv-code-block" style={{ padding: '6px 8px', fontSize: 10.5 }}>
                            {JSON.stringify(tc.arguments, null, 2)}
                          </pre>
                          {(tc.resultSummary || tc.error) && (
                            <div className="otv-muted" style={{ fontSize: 11 }}>
                              {tc.error ?? tc.resultSummary}
                            </div>
                          )}
                        </div>
                      </details>
                    ))}
                  </div>
                )}

                <div>
                  {msg.content || (msg.streaming ? (isZh ? '思考与编排工作流中...' : 'Orchestrating workflow...') : '')}
                </div>
              </div>
            ),
          )
        )}
        <div ref={streamEndRef} />
      </div>

      {/* Composer */}
      <div ref={composerRef} className="otv-agent-composer">
        {/* @ Mention Autocomplete Popover */}
        {mentionOpen && (
          <div className="otv-popover otv-mention-popover">
            <div className="otv-subtle" style={{ fontSize: 11, fontWeight: 600, padding: '4px 6px' }}>
              {isZh ? '提及 @模型 / @节点 / @资源' : 'Mention @Model / @Node / @Asset'}
            </div>
            {mentionCandidates.length === 0 ? (
              <div className="otv-subtle" style={{ fontSize: 11.5, padding: '8px' }}>
                {isZh ? '无匹配结果' : 'No matches'}
              </div>
            ) : (
              mentionCandidates.map((item) => (
                <Button
                  key={`${item.kind}:${item.id}`}
                  type="button"
                  variant="plain"
                  className="otv-mention-item"
                  onClick={() => pickMention(item)}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                    <span style={{ fontWeight: 600 }}>{item.label}</span>
                    {item.sublabel && (
                      <span className="otv-subtle" style={{ fontSize: 10.5 }}>
                        {item.sublabel}
                      </span>
                    )}
                  </div>
                  <span
                    className={`otv-badge ${
                      item.kind === 'model' ? 'otv-badge-gold' : item.kind === 'node' ? 'otv-badge-accent' : 'otv-badge-cyan'
                    }`}
                  >
                    {item.kind === 'model'
                      ? isZh
                        ? '模型'
                        : 'Model'
                      : item.kind === 'node'
                        ? isZh
                          ? '节点'
                          : 'Node'
                        : isZh
                          ? '资源'
                          : 'Asset'}
                  </span>
                </Button>
              ))
            )}
          </div>
        )}

        {/* / Skill Shortcut Menu */}
        {slashOpen && (
          <div className="otv-popover otv-mention-popover">
            <div className="otv-subtle" style={{ fontSize: 11, fontWeight: 600, padding: '4px 6px' }}>
              {isZh ? '内置创作技能快捷指令' : 'Built-in Skill Shortcuts'}
            </div>
            {SLASH_COMMANDS.map((sc) => (
              <Button
                key={sc.cmd}
                type="button"
                variant="plain"
                className="otv-mention-item"
                onClick={() => {
                  setInput(sc.insert);
                  setSlashOpen(false);
                  textareaRef.current?.focus();
                }}
              >
                <span style={{ fontWeight: 600 }}>{sc.cmd}</span>
                <span className="otv-subtle" style={{ fontSize: 11 }}>{sc.label}</span>
              </Button>
            ))}
          </div>
        )}

        {/* Attached Selected Node Chips & Uploaded Files */}
        {(selectedNodes.length > 0 || attachments.length > 0 || mentions.length > 0) && (
          <div className="otv-agent-chips-row">
            {selectedNodes.map((n) => (
              <span key={n.id} className="otv-badge otv-badge-accent">
                <span>{n.data.label}</span>
                <Button
                  type="button"
                  variant="plain"
                  style={{ display: 'inline-flex', padding: 0, color: 'inherit', cursor: 'pointer' }}
                  aria-label={isZh ? '移除节点引用' : 'Detach node'}
                  onClick={() => setSelectedNodeIds(selectedNodeIds.filter(id => id !== n.id))}
                >
                  <X size={11} aria-hidden="true" />
                </Button>
              </span>
            ))}
            {mentions.map((item) => (
              <span key={item.kind + ':' + item.id} className="otv-badge otv-badge-accent">
                <span>@{item.label}</span>
                <Button
                  type="button"
                  variant="plain"
                  style={{ display: 'inline-flex', padding: 0, color: 'inherit', cursor: 'pointer' }}
                  aria-label={isZh ? '移除引用' : 'Remove reference'}
                  onClick={() => setMentions((prev) => prev.filter((m) => m !== item))}
                >
                  <X size={11} aria-hidden="true" />
                </Button>
              </span>
            ))}
            {attachments.map((att, idx) => (
              <span key={`${att.relativePath}-${idx}`} className="otv-badge otv-badge-cyan">
                <span>{att.name}</span>
                <Button
                  type="button"
                  variant="plain"
                  style={{ display: 'inline-flex', padding: 0, color: 'inherit', cursor: 'pointer' }}
                  aria-label={isZh ? '移除附件' : 'Remove attachment'}
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <X size={11} aria-hidden="true" />
                </Button>
              </span>
            ))}
          </div>
        )}

        {selectedAgentId === 'opentv-native' && !nativeModelCheck.ready && (
          <div
            data-testid="agent-provider-missing-banner"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--od-space-6)',
              padding: 'var(--od-space-8) var(--od-space-10)',
              marginBottom: 'var(--od-space-6)',
              borderRadius: 'var(--od-radius-md)',
              background: 'var(--otv-surface-2)',
              border: '1px solid var(--otv-border)',
              fontSize: 'var(--od-text-xs)',
              lineHeight: 1.45,
            }}
          >
            <div className="otv-muted">{nativeModelCheck.reason}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)', flexWrap: 'wrap' }}>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => openSettings('providers')}
              >
                {isZh ? '配置供应商密钥' : 'Configure API Key'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setConfigOpen(true)}
              >
                {isZh ? '切换文本模型' : 'Switch Model'}
              </Button>
            </div>
          </div>
        )}

        <div className="otv-agent-header-row">
          <SelectDropdown
            size="sm"
            placement="top-start"
            style={{ flex: '1 1 0', minWidth: 0 }}
            testId="agent-scope"
            value={choices.executionScope ?? ''}
            disabled={execMode === 'plan' || sending}
            ariaLabel={isZh ? '本轮运行范围' : 'Execution scope for this turn'}
            options={[
              { value: '', label: isZh ? '按任务指定节点' : 'Task-specific nodes' },
              { value: 'selected', label: isZh ? '仅限选中节点' : 'Selected nodes only', disabled: !selectedNodes.length },
              { value: 'all', label: isZh ? '本轮允许整图运行（可能产生费用）' : 'Allow full workflow this turn (may incur charges)', shortLabel: isZh ? '本轮允许整图' : 'Allow all this turn', disabled: execMode !== 'auto' },
            ]}
            onValueChange={(value) => setChoices({ ...choices, executionScope: value === 'all' || value === 'selected' ? value : undefined })}
          />
          <SelectDropdown
            size="sm"
            placement="top-end"
            style={{ flex: '1 1 0', minWidth: 0 }}
            testId="agent-media-source"
            value={choices.requiredProviderId ?? ''}
            disabled={sending}
            ariaLabel={isZh ? '本轮媒体来源' : 'Media provider for this turn'}
            options={[{ value: '', label: isZh ? '媒体来源 · 默认' : 'Default media provider' }, ...mediaSources]}
            onValueChange={(value) => setChoices({ ...choices, requiredProviderId: value || undefined })}
          />
        </div>

        <div className="otv-agent-composer-box">
          <textarea
            ref={textareaRef}
            rows={2}
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && (mentionOpen || slashOpen)) {
                e.preventDefault();
                setMentionOpen(false);
                setSlashOpen(false);
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              isZh
                ? '输入 @ 引用节点，或指定模型完成任务...'
                : 'Type @ to reference nodes or specify a model...'
            }
          />

          <div className="otv-agent-composer-toolbar" data-testid="agent-composer-toolbar">
            <div className="otv-agent-composer-left">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => void handleUploadAttachment(e.target.files)}
              />
              <IconButton
                type="button"
                variant="ghost"
                size="sm"
                className="otv-agent-composer-icon-btn"
                title={isZh ? '上传本地文件/剧本' : 'Upload file'}
                aria-label={isZh ? '上传本地文件/剧本' : 'Upload file'}
                icon={<Upload size={13} strokeWidth={1.7} aria-hidden="true" />}
                onClick={() => fileInputRef.current?.click()}
              />
              <IconButton
                type="button"
                variant="ghost"
                size="sm"
                className="otv-agent-composer-icon-btn"
                title={isZh ? '@ 提及模型/节点/资源' : '@ Mention'}
                aria-label={isZh ? '@ 提及模型/节点/资源' : '@ Mention'}
                icon={<AtSign size={13} strokeWidth={1.7} aria-hidden="true" />}
                onClick={() => {
                  setMentionOpen((v) => !v);
                  setSlashOpen(false);
                }}
              />
              <IconButton
                type="button"
                variant="ghost"
                size="sm"
                className="otv-agent-composer-icon-btn"
                title={isZh ? '/ 快捷导演技能' : '/ Skill shortcuts'}
                aria-label={isZh ? '/ 快捷导演技能' : '/ Skill shortcuts'}
                icon={<Slash size={13} strokeWidth={1.7} aria-hidden="true" />}
                onClick={() => {
                  setSlashOpen((v) => !v);
                  setMentionOpen(false);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="otv-agent-composer-agent-btn"
                data-testid="agent-composer-agent-btn"
                onClick={() => setConfigOpen((v) => !v)}
                title={`${activeAgentLabel} · ${activeModelLabel}`}
              >
                <span className="otv-tab-label">{activeAgentLabel}</span>
              </Button>
            </div>

            <div className="otv-agent-composer-right">
              <SelectDropdown
                variant="ghost"
                size="sm"
                placement="top-end"
                className="otv-agent-composer-mode-trigger"
                testId="agent-composer-mode"
                value={execMode}
                onValueChange={(val) => {
                  const mode = val as AgentExecutionMode;
                  setExecMode(mode);
                  setChoices({ ...choices, mode, executionScope: choices.executionScope === 'selected' ? 'selected' : undefined });
                }}
                ariaLabel={isZh ? '执行模式' : 'Execution Mode'}
                options={[
                  { value: 'auto', label: isZh ? '自动' : 'Auto' },
                  { value: 'plan', label: isZh ? '仅规划' : 'Plan' },
                  { value: 'canvas-only', label: isZh ? '仅改画布' : 'Canvas Only' },
                ]}
              />

              <Button
                type="button"
                variant="primary"
                size="sm"
                className="otv-btn-primary otv-agent-composer-send-btn"
                data-testid="agent-composer-send-btn"
                loading={sending}
                disabled={!input.trim() || !activeProjectId}
                icon={
                  sending ? undefined : (
                    <span className="otv-agent-composer-send-icon">
                      <Send size={12} aria-hidden="true" />
                    </span>
                  )
                }
                onClick={() => void handleSend()}
              >
                <span>{isZh ? '发送' : 'Send'}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
