import { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Cpu,
  KeyRound,
  LogIn,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import type { AgentExplicitSettings, NodeType } from '@shared/types';
import type { WorkflowScope } from '@shared/workflow-scope';
import type { AgentTurnInput } from '../../api/client';
import { navigateApp } from '../../router/navigation';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { isOpenDesignAccountEnabled } from '../../utils/providerReadiness';

export type ProviderSetupPendingAction = ({ projectId: string; canvasId: string; revision?: string } & (
  | {
      kind: 'run-node';
      nodeId: string;
      overrides?: Record<string, unknown>;
      nodeType?: NodeType;
      nodeTitle?: string;
      forceSetup?: boolean;
    }
  | {
      kind: 'run-workflow';
      scope: WorkflowScope;
      forceSetup?: boolean;
    }
  | {
      kind: 'agent-message';
      sessionId: string;
      payload: AgentTurnInput;
      delivery: 'turn' | 'message';
    }))
  | {
      kind: 'home-launch';
      prompt: string;
      agentId: string;
      modelId?: string;
      explicitSettings?: AgentExplicitSettings;
    };

interface ProviderSetupModalProps {
  pendingAction?: ProviderSetupPendingAction;
}

export function ProviderSetupModal({ pendingAction }: ProviderSetupModalProps) {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const isZh = locale === 'zh-CN';
  const accountStatus = useAppStore((s) => s.accountStatus);
  const standalone = useAppStore(s => s.standalone);
  const canLogin = useAppStore(s => s.canLogin);
  const providers = useAppStore((s) => s.providers);
  const loginOpenDesign = useAppStore((s) => s.loginOpenDesign);
  const openSettings = useAppStore((s) => s.openSettings);
  const closeModal = useAppStore((s) => s.closeModal);
  const runNode = useAppStore((s) => s.runNode);
  const runWorkflow = useAppStore((s) => s.runWorkflow);
  const createProject = useAppStore((s) => s.createProject);
  const sendAgentMessage = useAppStore((s) => s.sendAgentMessage);
  const pushToast = useAppStore((s) => s.pushToast);

  const [signingIn, setSigningIn] = useState(false);
  const [waitingOAuth, setWaitingOAuth] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [wasSignedInOnOpen] = useState(() => isOpenDesignAccountEnabled(accountStatus, providers));
  const [initialCheckedAt] = useState(() => accountStatus?.checkedAt);
  const [signInInitiated, setSignInInitiated] = useState(false);

  const forceSetup =
    pendingAction && 'forceSetup' in pendingAction && Boolean(pendingAction.forceSetup);
  const openDesignReady = isOpenDesignAccountEnabled(accountStatus, providers);
  const reauthenticated =
    openDesignReady &&
    (!wasSignedInOnOpen ||
      (signInInitiated && !signingIn && accountStatus?.checkedAt !== initialCheckedAt));
  const isSignedIn = (!forceSetup || reauthenticated) && openDesignReady;
  const showLocalH3Shortcut =
    !pendingAction ||
    pendingAction.kind === 'run-workflow' ||
    (pendingAction.kind === 'run-node' && pendingAction.nodeType === 'video');

  const handleOpenDesignSignIn = async () => {
    setWaitingOAuth(false);
    setSignInInitiated(true);
    setSigningIn(true);
    try {
      await loginOpenDesign();
      if (!standalone) return;
      const latest = useAppStore.getState().accountStatus;
      if (latest?.error || !latest?.connectorInstalled) {
        pushToast(
          latest?.error || (isZh ? '未找到 OpenDesign 登录组件，请先安装 vela-cli。' : 'Install vela-cli to sign in to OpenDesign.'),
          'error',
        );
        return;
      }
      if (!latest.signedIn) {
        setWaitingOAuth(true);
        pushToast(
          isZh
            ? '已在浏览器打开 OpenDesign 授权页，完成登录后将自动同步'
            : 'Opened OpenDesign sign-in in your browser. Status will sync automatically.',
          'info',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : isZh ? '启动登录失败' : 'Failed to start sign-in',
        'error',
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleContinueGenerate = async () => {
    setResuming(true);
    try {
      if (!pendingAction) return closeModal();
      const state = useAppStore.getState();
      if (pendingAction.kind !== 'home-launch' && (state.activeProjectId !== pendingAction.projectId || state.activeCanvasId !== pendingAction.canvasId ||
          state.getActiveCanvas()?.revision !== pendingAction.revision)) {
        closeModal();
        pushToast(isZh ? '画布已改变，请确认后重新运行。' : 'Canvas changed. Check your target before running again.', 'warning');
        return;
      }
      // Accept the pending action. A dismissal via closeModal restores its draft.
      useAppStore.setState({ modal: null });
      if (pendingAction.kind === 'run-node') {
        await runNode(pendingAction.nodeId, pendingAction.overrides);
      } else if (pendingAction.kind === 'run-workflow') {
        await runWorkflow(pendingAction.scope);
      } else if (pendingAction.kind === 'home-launch') {
        const shortTitle = pendingAction.prompt.replace(/\s+/g, ' ').slice(0, 18);
        const created = await createProject({
          name: shortTitle || (isZh ? 'AI 创作项目' : 'AI Studio Project'),
          kind: 'short-drama',
          aspectRatio: '9:16',
          description: pendingAction.prompt,
          initialPrompt: pendingAction.prompt,
          launchAgent: true,
          agentId: pendingAction.agentId,
          modelId: pendingAction.modelId,
          explicitSettings: pendingAction.explicitSettings,
        });
        const cid = useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
        navigateApp(buildWorkspacePath(created.id, 'canvas', cid));
      } else if (pendingAction.kind === 'agent-message') {
        await sendAgentMessage(
          pendingAction.projectId, pendingAction.sessionId, pendingAction.payload, pendingAction.delivery, pendingAction.revision,
        );
      }
    } finally {
      setResuming(false);
    }
  };

  const targetSummary =
    pendingAction?.kind === 'run-workflow'
      ? 'nodeIds' in pendingAction.scope
        ? isZh ? `指定的 ${pendingAction.scope.nodeIds.length} 个节点` : `${pendingAction.scope.nodeIds.length} specified nodes`
        : isZh ? '当前整集工作流' : 'Current workflow'
      : pendingAction?.kind === 'home-launch' || pendingAction?.kind === 'agent-message'
        ? isZh
          ? '你的创作指令'
          : 'Your creative prompt'
        : pendingAction?.nodeTitle
          ? isZh ? `「${pendingAction.nodeTitle}」` : `"${pendingAction.nodeTitle}"`
          : isZh
            ? '当前节点'
            : 'Current node';

  return (
    <div
      className="otv-modal-backdrop"
      onClick={closeModal}
      data-testid="provider-setup-modal"
    >
      <div
        className="otv-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="provider-setup-title"
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="otv-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)' }}>
            {isSignedIn ? (
              <CheckCircle2 size={18} style={{ color: 'var(--otv-green)' }} aria-hidden="true" />
            ) : (
              <Sparkles size={18} style={{ color: 'var(--otv-cyan)' }} aria-hidden="true" />
            )}
            <h2 id="provider-setup-title" className="otv-modal-title">
              {isSignedIn
                ? isZh
                  ? '已连接 OpenDesign，准备就绪'
                  : 'OpenDesign Connected — Ready to Generate'
                : isZh
                  ? '准备生成你的第一个镜头'
                  : 'Ready to Generate Your First Shot'}
            </h2>
          </div>
          <IconButton
            type="button"
            variant="ghost"
            size="md"
            aria-label={t.app.close}
            icon={<X size={16} aria-hidden="true" />}
            onClick={closeModal}
          />
        </div>

        <div
          className="otv-modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-16)' }}
        >
          {isSignedIn ? (
            <div
              className="otv-card otv-card-pad"
              style={{
                background: 'var(--otv-surface-2)',
                gap: 'var(--od-space-12)',
              }}
              data-testid="provider-setup-ready"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)' }}>
                <span className="otv-badge otv-badge-success">
                  {isZh ? '已登录' : 'Signed In'}
                </span>
                <strong style={{ fontSize: 'var(--od-text-md)' }}>
                  {accountStatus?.displayName || accountStatus?.email || 'OpenDesign Cloud'}
                </strong>
              </div>
              <div className="otv-muted" style={{ fontSize: 'var(--od-text-sm)' }}>
                {isZh
                  ? `${targetSummary} 的提示词与参数已完整保留。确认后将立即开始生成。`
                  : `Your prompt and parameters for ${targetSummary} are preserved. Confirm below to start generating.`}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--od-space-8)' }}>
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  loading={resuming}
                  icon={resuming ? undefined : <Zap size={14} aria-hidden="true" />}
                  onClick={() => void handleContinueGenerate()}
                  data-testid="provider-setup-continue-btn"
                >
                  <span>{isZh ? '确认并继续生成' : 'Confirm & Continue'}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  onClick={closeModal}
                >
                  <span>{isZh ? '先回画布看看' : 'Back to Canvas'}</span>
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="otv-muted" style={{ fontSize: 'var(--od-text-sm)' }}>
                {isZh
                  ? `${targetSummary} 的提示词与参数已为你保留。选择一种模型接入方式即可立刻开始生成：`
                  : `Your prompt and parameters for ${targetSummary} are safely preserved. Choose how you want to run multimodal models:`}
              </div>

              <div className="otv-grid-2">
                {/* Primary Path: OpenDesign Cloud */}
                <div
                  className="otv-card otv-card-pad"
                  style={{
                    background: 'var(--otv-grad-banner)',
                    borderColor: 'var(--otv-accent)',
                    gap: 'var(--od-space-12)',
                    justifyContent: 'space-between',
                  }}
                  data-testid="provider-setup-opendesign-card"
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-10)' }}>
                    <div className="otv-form-row">
                      <strong style={{ fontSize: 'var(--od-text-md)' }}>
                        {isZh ? '一键登录 OpenDesign' : 'Sign in with OpenDesign'}
                      </strong>
                      <span className="otv-badge otv-badge-gold">
                        {isZh ? '推荐 · 免配 Key' : 'Zero-Key'}
                      </span>
                    </div>
                    <div className="otv-muted" style={{ fontSize: 'var(--od-text-xs)' }}>
                      {isZh
                        ? '无需分别注册和配置多家密钥，1 个账号直接跑通全模态短剧工作流。'
                        : 'Skip managing multiple API keys. One account unlocks the full multimodal pipeline.'}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 'var(--od-space-6)',
                        fontSize: 'var(--od-text-xs)',
                      }}
                    >
                      <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                        <Check size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                        <span>
                          {isZh
                            ? '直连 Nano Banana 3、MiniMax H3、HappyWan 与 TTS'
                            : 'Instant access to Nano Banana 3, MiniMax H3, HappyWan & TTS'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                        <Check size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                        <span>
                          {isZh
                            ? '1/10 成本路由，60 秒 12 镜短剧约 $0.35 ~ $0.65'
                            : '1/10-cost routing — ~12-shot 60s drama for $0.35–$0.65'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                        <Check size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                        <span>
                          {isZh
                            ? '登录后自动同步状态，可随时与 BYOK 混编'
                            : 'Auto-syncs after browser login; mix freely with BYOK anytime'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-8)' }}>
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      disabled={!canLogin}
                      title={canLogin ? undefined : t.app.hostSignInUnavailable}
                      loading={signingIn}
                      icon={signingIn ? undefined : <LogIn size={14} aria-hidden="true" />}
                      onClick={() => void handleOpenDesignSignIn()}
                      data-testid="provider-setup-signin-btn"
                    >
                      <span>
                        {waitingOAuth
                          ? isZh
                            ? '等待浏览器完成登录…'
                            : 'Waiting for browser sign-in…'
                          : isZh
                            ? '一键登录 OpenDesign'
                            : 'Sign in with OpenDesign'}
                      </span>
                    </Button>
                    {waitingOAuth && accountStatus?.authUrl && (
                      <div
                        className="otv-subtle"
                        style={{
                          fontSize: 'var(--od-text-xs)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 'var(--od-space-6)',
                        }}
                      >
                        <span>
                          {isZh ? '未自动弹出浏览器？' : 'Browser did not open?'}
                        </span>
                        <a
                          href={accountStatus.authUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            color: 'var(--otv-cyan)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 'var(--od-space-2)',
                          }}
                        >
                          <span>{isZh ? '手动打开' : 'Open link'}</span>
                          <ArrowUpRight size={12} aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                {/* Secondary Path: BYOK */}
                <div
                  className="otv-card otv-card-pad"
                  style={{
                    background: 'var(--otv-surface-2)',
                    gap: 'var(--od-space-12)',
                    justifyContent: 'space-between',
                  }}
                  data-testid="provider-setup-byok-card"
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-10)' }}>
                    <div className="otv-form-row">
                      <strong style={{ fontSize: 'var(--od-text-md)' }}>
                        {isZh ? '自带 API Key（BYOK）' : 'Bring Your Own Key'}
                      </strong>
                      <span className="otv-badge otv-badge-success">
                        {isZh ? '永久免费' : 'Free'}
                      </span>
                    </div>
                    <div className="otv-muted" style={{ fontSize: 'var(--od-text-xs)' }}>
                      {isZh
                        ? '开源本地画布永久免费，自带密钥零加价按量直连模型供应商。'
                        : 'Open-source studio is free forever. Connect your own provider keys with zero markup.'}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 'var(--od-space-6)',
                        fontSize: 'var(--od-text-xs)',
                      }}
                    >
                      <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                        <Check size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                        <span>
                          {isZh
                            ? '支持 AtlasCloud / fal.ai / WaveSpeed / OpenRouter'
                            : 'Supports AtlasCloud, fal.ai, WaveSpeed & OpenRouter'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                        <Check size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                        <span>
                          {isZh
                            ? '密钥仅保存在本机配置文件，绝不上传'
                            : 'Keys stay strictly in your local machine config'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 'var(--od-space-6)' }}>
                        <Check size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                        <span>
                          {isZh
                            ? '支持自定义 OpenAI-Compatible 端点与 ComfyUI'
                            : 'Works with custom OpenAI-compatible endpoints & ComfyUI'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    icon={<KeyRound size={14} aria-hidden="true" />}
                    onClick={() => {
                      closeModal();
                      openSettings('providers');
                    }}
                    data-testid="provider-setup-byok-btn"
                  >
                    <span>{isZh ? '去配置模型密钥' : 'Configure API Keys'}</span>
                  </Button>
                </div>
              </div>

              {showLocalH3Shortcut && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 'var(--od-space-8)',
                    paddingTop: 'var(--od-space-8)',
                    borderTop: '1px solid var(--otv-border-subtle)',
                  }}
                >
                  <span
                    className="otv-subtle"
                    style={{
                      fontSize: 'var(--od-text-xs)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 'var(--od-space-6)',
                    }}
                  >
                    <Cpu size={13} aria-hidden="true" />
                    <span>
                      {isZh
                        ? '本机有独立显卡或 Apple Silicon？支持本地免费运行 MiniMax H3 ($0/s)'
                        : 'Have a local GPU or Apple Silicon? Run MiniMax H3 locally at $0/s'}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      closeModal();
                      openSettings('local-h3');
                    }}
                    data-testid="provider-setup-local-h3-btn"
                  >
                    <span>{isZh ? '去启用本地 H3 →' : 'Setup Local H3 →'}</span>
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
