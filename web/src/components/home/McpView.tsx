import { DEFAULT_MCP_URL, DEFAULT_OPENTV_PORT } from '@shared/ports';
import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Plug,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
  Unplug,
  Wrench,
} from 'lucide-react';
import { Alert } from 'open-design-ui/alert';
import { Button } from 'open-design-ui/button';
import { Tabs, TabsIndicator, TabsList, TabsTrigger } from 'open-design-ui/tabs';
import {
  api,
  type McpCheckResponse,
  type McpClientConfig,
  type McpToolCategory,
} from '../../api/client';
import { useAppStore, useI18n } from '../../store/useAppStore';

type ToolFilterCategory = 'all' | McpToolCategory;

const CATEGORY_LABELS: Record<ToolFilterCategory, { zh: string; en: string }> = {
  all: { zh: '全部工具', en: 'All Tools' },
  project: { zh: '项目与诊断', en: 'Project & Doctor' },
  canvas: { zh: '画布编排', en: 'Canvas Graph' },
  asset: { zh: '资源管理', en: 'Assets & Media' },
  execution: { zh: '执行与模型', en: 'Run, Jobs & Models' },
  export: { zh: '导出与模板', en: 'Export & Templates' },
};

const FALLBACK_RESOURCES = [
  {
    uri: 'opentv://skills/director',
    name: 'opentv-director',
    title: 'OpenTV Director Skill',
    description: 'How coding agents operate an OpenTV local folder & MCP tools to build infinite-canvas video workflows.',
  },
  {
    uri: 'opentv://skills/short-drama',
    name: 'opentv-short-drama',
    title: '9:16 Short Drama Skill',
    description: 'End-to-end 9:16 vertical short drama production playbook (script -> keyframes -> H3/HappyWan -> TTS/BGM -> FFmpeg).',
  },
  {
    uri: 'opentv://skills/comic-drama',
    name: 'opentv-comic-drama',
    title: 'Motion Comic Skill',
    description: 'End-to-end motion comic production playbook (novel -> character sheet -> panels -> motion video -> FFmpeg).',
  },
  {
    uri: 'opentv://project/current/canvas',
    name: 'current-canvas',
    title: 'Current Active Canvas JSON',
    description: 'Live JSON snapshot of the active or most recently updated OpenTV project and its active canvas.',
  },
];

export function McpView() {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const isZh = locale === 'zh-CN';
  const mcpConfig = useAppStore((s) => s.mcpConfig);
  const localAgents = useAppStore((s) => s.localAgents);
  const refreshAgents = useAppStore((s) => s.refreshAgents);
  const refreshMcpConfig = useAppStore((s) => s.refreshMcpConfig);
  const openModal = useAppStore((s) => s.openModal);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [checkingMcp, setCheckingMcp] = useState(false);
  const [mcpCheck, setMcpCheck] = useState<McpCheckResponse | null>(null);
  const [mcpCheckError, setMcpCheckError] = useState<string | null>(null);
  const [setupTransport, setSetupTransport] = useState<'stdio' | 'http'>('stdio');
  const [installingHostId, setInstallingHostId] = useState<string | null>(null);
  const [deeplinkingHostId, setDeeplinkingHostId] = useState<string | null>(null);
  const [uninstallingHostId, setUninstallingHostId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [hostInstallStatus, setHostInstallStatus] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});
  const [toolCategory, setToolCategory] = useState<ToolFilterCategory>('all');
  const [toolSearch, setToolSearch] = useState('');

  const localizeOutdatedReason = (rawReason: string | undefined): string => {
    if (!rawReason) {
      return isZh ? '启动器路径或内置 Skills 需要同步更新。' : 'Launcher or bundled skills need sync.';
    }
    if (!isZh) return rawReason;
    const parts: string[] = [];
    if (rawReason.includes('older OpenTV path')) parts.push('受管启动器指向旧版路径');
    if (rawReason.includes('no longer exists')) parts.push('运行时路径已失效');
    if (rawReason.includes('main macOS app binary')) parts.push('需升级为 Helper 静默运行时');
    if (rawReason.includes('current managed launcher')) parts.push('配置未指向当前受管启动器');
    if (rawReason.includes('HTTP endpoint')) parts.push('HTTP 端口与当前服务不一致');
    if (rawReason.includes('skills need sync')) parts.push('内置 Skills 需更新同步');
    return parts.length > 0 ? `${parts.join('，')}。` : rawReason;
  };

  const openExternalDeeplink = async (url: string): Promise<{ ok: boolean; error?: string }> => {
    const desktopBridge = (
      window as unknown as {
        __OPENTV_DESKTOP__?: {
          openExternal?: (targetUrl: string) => Promise<{ ok: boolean; error?: string }>;
        };
      }
    ).__OPENTV_DESKTOP__;
    if (desktopBridge?.openExternal) {
      return desktopBridge.openExternal(url);
    }
    window.location.assign(url);
    return { ok: true };
  };

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore
    }
  };

  const runMcpSelfCheck = async () => {
    setCheckingMcp(true);
    setMcpCheckError(null);
    try {
      const result = await api.checkMcpConnection('both');
      setMcpCheck(result);
    } catch (error) {
      setMcpCheckError(error instanceof Error ? error.message : String(error));
    } finally {
      setCheckingMcp(false);
    }
  };

  const installToHost = async (client: McpClientConfig) => {
    const hostId = client.hostId ?? client.id;
    setInstallingHostId(client.id);
    try {
      const res = await api.setupMcpHost({
        host: hostId,
        transport: setupTransport,
        installSkills: true,
        verify: true,
      });
      const verified = res.verification?.ok;
      const toolCount = res.verification?.toolCount ?? mcpConfig?.tools?.length;
      const verifiedTools = toolCount == null
        ? ''
        : isZh ? `，${toolCount} 个工具` : `, ${toolCount} tools`;
      const target = res.setup.configFile ?? res.setup.launcherPath;
      const isHandoff = res.setup.registrationMode === 'agent-handoff';
      const feedback = {
        ok: res.setup.ok && verified !== false,
        message: isZh
          ? isHandoff
            ? verified
              ? `已生成受管启动器 ${res.setup.launcherPath}（握手通过${verifiedTools}），请复制下方配置粘贴到 ${client.name}`
              : `已生成受管启动器 ${res.setup.launcherPath}${res.verification?.error ? `；握手提示：${res.verification.error}` : '（请复制下方配置粘贴到客户端）'}`
            : verified
              ? `已写入 ${target}（真实握手通过${verifiedTools}，已同步 ${res.setup.installedSkills.length} 个 Skill）`
              : `已写入 ${target}${res.verification?.error ? `；握手提示：${res.verification.error}` : ''}`
          : isHandoff
            ? verified
              ? `Generated managed launcher ${res.setup.launcherPath} (handshake verified${verifiedTools}). Paste the snippet below into ${client.name}.`
              : `Generated managed launcher ${res.setup.launcherPath}${res.verification?.error ? `; probe: ${res.verification.error}` : ''}. Paste the snippet below into ${client.name}.`
            : verified
              ? `Configured ${target} (handshake verified${verifiedTools}, ${res.setup.installedSkills.length} skills synced)`
              : `Configured ${target}${res.verification?.error ? `; probe: ${res.verification.error}` : ''}`,
      };
      setHostInstallStatus((prev) => ({ ...prev, [client.id]: feedback }));
      setSyncNotice(feedback);
      await refreshMcpConfig();
    } catch (error) {
      const feedback = {
        ok: false,
        message: `${client.name}: ${error instanceof Error ? error.message : String(error)}`,
      };
      setHostInstallStatus((prev) => ({ ...prev, [client.id]: feedback }));
      setSyncNotice(feedback);
    } finally {
      setInstallingHostId(null);
    }
  };

  const uninstallFromHost = async (client: McpClientConfig) => {
    const hostId = client.hostId ?? client.id;
    setUninstallingHostId(client.id);
    try {
      const res = await api.uninstallMcpHost({ host: hostId, removeSkills: true });
      const info = res.uninstall;
      const feedback = {
        ok: true,
        message: isZh
          ? `已断开 ${client.name}${info.keptSharedSkills ? '（共享目录的 Skill 保留给其他已连宿主）' : info.removedSkills.length ? `，并清理 ${info.removedSkills.length} 个受管 Skill` : ''}`
          : `Disconnected ${client.name}${info.keptSharedSkills ? ' (kept shared skills for other connected hosts)' : info.removedSkills.length ? ` and removed ${info.removedSkills.length} managed skills` : ''}`,
      };
      setHostInstallStatus((prev) => ({ ...prev, [client.id]: feedback }));
      setSyncNotice(feedback);
      await refreshMcpConfig();
    } catch (error) {
      const feedback = {
        ok: false,
        message: `${client.name}: ${error instanceof Error ? error.message : String(error)}`,
      };
      setHostInstallStatus((prev) => ({ ...prev, [client.id]: feedback }));
      setSyncNotice(feedback);
    } finally {
      setUninstallingHostId(null);
    }
  };

  const syncAllHosts = async () => {
    setSyncingAll(true);
    setSyncNotice(null);
    try {
      const res = await api.syncMcpHosts();
      const s = res.sync;
      if (s.skippedTranslocated) {
        setSyncNotice({
          ok: false,
          message: isZh
            ? '当前运行在 macOS 临时随机路径（App Translocation），请先将 OpenTV.app 移至「应用程序」后重试。'
            : 'OpenTV is running from macOS App Translocation. Move OpenTV.app to /Applications and relaunch first.',
        });
      } else if (s.synced) {
        setSyncNotice({
          ok: true,
          message: isZh
            ? `已完成同步：启动器${s.launcherUpdated ? '已更新' : '已是最新'}，修复宿主 ${s.updatedHosts.length} 个，同步 Skill ${s.updatedSkills.length} 个。`
            : `Sync complete: launcher ${s.launcherUpdated ? 'updated' : 'up to date'}, ${s.updatedHosts.length} host(s) healed, ${s.updatedSkills.length} skill(s) refreshed.`,
        });
      } else {
        setSyncNotice({
          ok: true,
          message: isZh
            ? '所有已连接宿主的启动器与内置 Skills 均为最新。'
            : 'All connected hosts, launcher scripts, and bundled skills are already up to date.',
        });
      }
      await refreshMcpConfig();
    } catch (error) {
      setSyncNotice({
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSyncingAll(false);
    }
  };

  const openHostDeeplink = async (client: McpClientConfig) => {
    const deeplink =
      setupTransport === 'http'
        ? client.httpDeeplinkUrl ?? client.deeplinkUrl
        : client.stdioDeeplinkUrl ?? client.deeplinkUrl;
    if (!deeplink) return;
    setDeeplinkingHostId(client.id);
    try {
      if (setupTransport === 'stdio' && !client.connection?.launcherUpToDate) {
        await api.setupMcpHost({
          host: client.hostId ?? client.id,
          transport: 'stdio',
          launcherOnly: true,
          installSkills: true,
          verify: false,
        });
        await refreshMcpConfig();
      }
      const res = await openExternalDeeplink(deeplink);
      const feedback = {
        ok: res.ok,
        message: res.ok
          ? isZh
            ? `已通过官方协议唤起 ${client.name} 安装确认框（未直接改写其配置文件）。`
            : `Opened official ${client.name} install prompt without modifying its config directly.`
          : `${client.name}: ${res.error ?? 'Failed to open deeplink'}`,
      };
      setHostInstallStatus((prev) => ({ ...prev, [client.id]: feedback }));
      setSyncNotice(feedback);
    } catch (error) {
      const feedback = {
        ok: false,
        message: `${client.name}: ${error instanceof Error ? error.message : String(error)}`,
      };
      setHostInstallStatus((prev) => ({ ...prev, [client.id]: feedback }));
      setSyncNotice(feedback);
    } finally {
      setDeeplinkingHostId(null);
    }
  };

  const endpointUrl = mcpConfig?.endpoint ?? DEFAULT_MCP_URL;
  const endpointPort = useMemo(() => {
    try {
      const parsed = new URL(endpointUrl);
      return parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    } catch {
      return String(DEFAULT_OPENTV_PORT);
    }
  }, [endpointUrl]);
  const stdioCmd = mcpConfig?.stdioCommand ?? 'npm run mcp --silent';
  const timeoutSec = mcpConfig?.recommendedTimeoutSec ?? 1200;

  const clients: McpClientConfig[] = mcpConfig?.clients ?? [
    {
      id: 'claude-code',
      hostId: 'claude',
      name: 'Claude Code',
      format: 'json',
      pathHint: '~/.claude.json',
      setupCommand: 'npm run setup -- --host claude',
      supportsOneClickSetup: true,
      configText: JSON.stringify(
        { mcpServers: { opentv: { type: 'http', url: endpointUrl } } },
        null,
        2,
      ),
    },
    {
      id: 'codex',
      hostId: 'codex',
      name: 'Codex CLI',
      format: 'toml',
      pathHint: '~/.codex/config.toml',
      setupCommand: 'npm run setup -- --host codex',
      supportsOneClickSetup: true,
      configText: `[mcp_servers.opentv]\nurl = "${endpointUrl}"\ntool_timeout_sec = ${timeoutSec}`,
    },
    {
      id: 'antigravity',
      hostId: 'agy',
      name: 'Antigravity',
      format: 'json',
      pathHint: '~/.gemini/config/mcp_config.json',
      setupCommand: 'npm run setup -- --host agy',
      supportsOneClickSetup: true,
      configText: JSON.stringify(
        { mcpServers: { opentv: { url: endpointUrl, timeoutSeconds: timeoutSec } } },
        null,
        2,
      ),
    },
    {
      id: 'cursor',
      hostId: 'cursor',
      name: 'Cursor',
      format: 'json',
      pathHint: '~/.cursor/mcp.json',
      setupCommand: 'npm run setup -- --host cursor',
      supportsOneClickSetup: true,
      configText: JSON.stringify(
        { mcpServers: { opentv: { url: endpointUrl } } },
        null,
        2,
      ),
    },
  ];

  const [activeClientId, setActiveClientId] = useState<string>(clients[0]?.id ?? 'claude-code');
  const activeClient = clients.find((c) => c.id === activeClientId) ?? clients[0];
  const activeConfigText = activeClient
    ? setupTransport === 'http'
      ? activeClient.httpConfigText ?? activeClient.configText
      : activeClient.stdioConfigText ?? activeClient.configText
    : '';
  const activeSetupCommand = activeClient
    ? setupTransport === 'http'
      ? activeClient.httpSetupCommand ??
        (activeClient.setupCommand ? `${activeClient.setupCommand} --transport http` : undefined)
      : activeClient.stdioSetupCommand ?? activeClient.setupCommand
    : undefined;
  const activeDeeplinkUrl = activeClient
    ? setupTransport === 'http'
      ? activeClient.httpDeeplinkUrl ?? activeClient.deeplinkUrl
      : activeClient.stdioDeeplinkUrl ?? activeClient.deeplinkUrl
    : undefined;

  const detectedAgentIds = useMemo(() => {
    const ids = new Set<string>();
    for (const agent of localAgents) {
      if (!agent.installed) continue;
      ids.add(agent.id);
      if (agent.id === 'cursor-agent') ids.add('cursor');
    }
    return ids;
  }, [localAgents]);

  const matrixClients = useMemo(() => {
    const eligible = clients.filter(
      (c) => c.supportsOneClickSetup === true || Boolean(c.deeplinkUrl),
    );
    const rank = (c: McpClientConfig) => {
      const st = c.connection?.status;
      if (st === 'outdated') return 0;
      if (st === 'connected' || st === 'handoff_ready') return 1;
      if (detectedAgentIds.has(c.hostId ?? '') || detectedAgentIds.has(c.id)) return 2;
      if (st === 'external_conflict') return 3;
      return 4;
    };
    return [...eligible].sort((a, b) => rank(a) - rank(b));
  }, [clients, detectedAgentIds]);

  const connectedCount = useMemo(
    () =>
      matrixClients.filter(
        (c) =>
          c.connection?.status === 'connected' ||
          c.connection?.status === 'outdated' ||
          c.connection?.status === 'handoff_ready',
      ).length,
    [matrixClients],
  );
  const outdatedCount = useMemo(
    () => matrixClients.filter((c) => c.connection?.status === 'outdated').length,
    [matrixClients],
  );
  const availableSkillCount = mcpConfig?.availableSkills?.length ?? 4;
  const anyHostBusy =
    installingHostId !== null ||
    deeplinkingHostId !== null ||
    uninstallingHostId !== null ||
    syncingAll;

  const tools = mcpConfig?.tools ?? [];
  const toolTotal = mcpConfig?.tools?.length ?? '—';
  const resources = mcpConfig?.resources?.length ? mcpConfig.resources : FALLBACK_RESOURCES;

  const categoryCounts = useMemo(() => {
    const counts: Record<ToolFilterCategory, number> = {
      all: tools.length,
      project: 0,
      canvas: 0,
      asset: 0,
      execution: 0,
      export: 0,
    };
    for (const tool of tools) {
      const cat = tool.category ?? 'canvas';
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [tools]);

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    return tools.filter((tool) => {
      if (toolCategory !== 'all' && (tool.category ?? 'canvas') !== toolCategory) {
        return false;
      }
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        (tool.title?.toLowerCase().includes(q) ?? false) ||
        (tool.description?.toLowerCase().includes(q) ?? false) ||
        (tool.params?.some((p) => p.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [tools, toolCategory, toolSearch]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }} data-testid="mcp-hub-view">
      {/* Page Header */}
      <div className="otv-page-header">
        <div>
          <h1 className="otv-page-title">
            {isZh ? 'MCP · Headless 无头创作接入' : 'MCP · Headless Studio Hub'}
          </h1>
          <div className="otv-page-subtitle">
            {isZh
              ? '零扫码本地直连，将项目管理、无限画布编排、本地资源导入、异步任务监控与 FFmpeg 合成导出完整开放给外部 Agent（支持本地无并发限制）。'
              : 'Zero-OAuth local MCP server exposing full headless control over projects, infinite-canvas DAGs, asset imports, job tracking, and local FFmpeg exports.'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="primary"
            size="lg"
            loading={checkingMcp}
            icon={checkingMcp ? undefined : <ShieldCheck size={14} aria-hidden="true" />}
            onClick={() => void runMcpSelfCheck()}
            data-testid="mcp-self-check-btn"
          >
            <span>
              {isZh
                ? checkingMcp
                  ? '握手中...'
                  : '真实握手自检'
                : checkingMcp
                  ? 'Checking...'
                  : 'Verify MCP'}
            </span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            icon={<RefreshCw size={14} aria-hidden="true" />}
            onClick={() => {
              void refreshAgents();
              void refreshMcpConfig();
            }}
          >
            <span>{t.app.refresh}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            icon={<Bot size={14} aria-hidden="true" />}
            onClick={() => openModal('settings', 'agents')}
          >
            <span>{t.settings.creativeAgent}</span>
          </Button>
        </div>
      </div>

      {/* macOS App Translocation Warning */}
      {mcpConfig?.translocated && (
        <Alert
          variant="warning"
          className="w-full"
          title={
            isZh
              ? '检测到 macOS 临时随机路径运行（App Translocation）'
              : 'Running from macOS App Translocation'
          }
          description={
            isZh
              ? '当前 OpenTV.app 位于下载目录或磁盘映像的临时路径，重启后会失效。请先将 OpenTV.app 拖入「应用程序 (/Applications)」并重新打开，再一键连接本地 Agent。'
              : 'OpenTV.app is running from a temporary randomized path that disappears after reboot. Move OpenTV.app to /Applications and relaunch before connecting local Agents.'
          }
        />
      )}

      {/* Real Handshake Self-Check Result */}
      {(mcpCheck || mcpCheckError) && (
        <div className="otv-card otv-card-pad" style={{ gap: 10 }} data-testid="mcp-self-check-result">
          <div className="otv-form-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {mcpCheck?.ok && !mcpCheckError ? (
                <CheckCircle2 size={15} style={{ color: 'var(--otv-success)' }} />
              ) : (
                <AlertCircle size={15} style={{ color: 'var(--otv-danger)' }} />
              )}
              <strong>
                {isZh
                  ? mcpCheck?.ok && !mcpCheckError
                    ? 'MCP 真实协议握手自检通过（initialize → tools/list → resources/list → probe）'
                    : 'MCP 自检发现异常（敏感凭据已自动脱敏）'
                  : mcpCheck?.ok && !mcpCheckError
                    ? 'MCP Real Handshake Passed (initialize → tools/list → resources/list → probe)'
                    : 'MCP Self-Check Failed (secrets redacted)'}
              </strong>
            </div>
            {mcpCheck?.checkedAt && (
              <span className="otv-subtle" style={{ fontSize: 11 }}>
                {new Date(mcpCheck.checkedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
          {mcpCheckError && (
            <Alert variant="error" className="w-full" description={mcpCheckError} />
          )}
          {mcpCheck && (
            <div className="otv-grid-2">
              {(['http', 'stdio'] as const).map((kind) => {
                const probe = mcpCheck[kind];
                if (!probe) return null;
                return (
                  <div
                    key={kind}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--otv-surface-2)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      fontSize: 12,
                    }}
                  >
                    <div className="otv-form-row">
                      <strong>{kind === 'http' ? 'Streamable HTTP (/mcp)' : 'Stdio MCP (mcp/index.ts)'}</strong>
                      <span className={`otv-badge ${probe.ok ? 'otv-badge-success' : ''}`}>
                        {probe.ok
                          ? `${probe.toolCount ?? '—'} tools · ${probe.latencyMs}ms`
                          : probe.code ?? 'FAILED'}
                      </span>
                    </div>
                    {probe.ok ? (
                      <div className="otv-subtle" style={{ fontSize: 11 }}>
                        {probe.serverName} {probe.serverVersion ?? ''} · {probe.resourceCount ?? 0} resources
                        {typeof probe.projectCount === 'number' ? ` · ${probe.projectCount} projects` : ''}
                      </div>
                    ) : (
                      <div style={{ fontSize: 11, color: 'var(--otv-danger)', wordBreak: 'break-word' }}>
                        {probe.error}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Compact Headless Highlights Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: 12,
        }}
      >
        <div className="otv-card otv-card-pad" style={{ gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }} className="otv-subtle">
            <Wrench size={13} />
            <span>{isZh ? 'Headless 工具覆盖' : 'Headless Tool Surface'}</span>
          </div>
          <div style={{ fontSize: 'var(--od-text-title)', fontWeight: 700 }}>{toolTotal} Tools</div>
          <div className="otv-subtle" style={{ fontSize: 11.5 }}>
            {isZh ? '项目 · 节点 · 资源导入 · 任务 · FFmpeg 导出' : 'Projects · Nodes · Assets · Jobs · FFmpeg'}
          </div>
        </div>
        <div className="otv-card otv-card-pad" style={{ gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }} className="otv-subtle">
            <Layers size={13} />
            <span>{isZh ? '兼容外部 Agent 宿主' : 'Supported Agent Hosts'}</span>
          </div>
          <div style={{ fontSize: 'var(--od-text-title)', fontWeight: 700 }}>{clients.length}+ Hosts</div>
          <div className="otv-subtle" style={{ fontSize: 11.5 }}>
            Codex · Claude · Agy · Cursor · WorkBuddy · DeepSeek
          </div>
        </div>
        <div className="otv-card otv-card-pad" style={{ gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }} className="otv-subtle">
            <Clock size={13} />
            <span>{isZh ? '长视频超时 & 并发保护' : 'Long Render & Safety'}</span>
          </div>
          <div style={{ fontSize: 'var(--od-text-title)', fontWeight: 700 }}>{Math.round(timeoutSec / 60)} min</div>
          <div className="otv-subtle" style={{ fontSize: 11.5 }}>
            {isZh ? '零扫码 · 本地无并发限制 · SHA-256 乐观锁' : 'Zero OAuth · Local concurrency · SHA-256 CAS'}
          </div>
        </div>
        <div className="otv-card otv-card-pad" style={{ gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }} className="otv-subtle">
            <BookOpen size={13} />
            <span>{isZh ? '内置 MCP 资源' : 'Built-In MCP Resources'}</span>
          </div>
          <div style={{ fontSize: 'var(--od-text-title)', fontWeight: 700 }}>{resources.length} Resources</div>
          <div className="otv-subtle" style={{ fontSize: 11.5 }}>
            {isZh ? '导演 / 短剧 / 漫剧剧本与实时画布快照' : 'Director / Drama / Comic playbooks + live canvas'}
          </div>
        </div>
      </div>

      {/* Local Host Connection Matrix (Docker Desktop / Pencil style) */}
      <section className="otv-card otv-card-pad" style={{ gap: 'var(--od-space-14)' }} data-testid="mcp-host-matrix">
        <div className="otv-form-row" style={{ flexWrap: 'wrap', gap: 'var(--od-space-10)' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 'var(--od-text-heading)', fontWeight: 600 }}>
                {isZh ? '本机 Agent 宿主连接状态' : 'Local Agent Host Connections'}
              </h2>
              <span className={`otv-badge ${connectedCount > 0 ? 'otv-badge-success' : ''}`}>
                {isZh ? `${connectedCount} 已连接` : `${connectedCount} Connected`}
              </span>
              {outdatedCount > 0 && (
                <span
                  className="otv-badge"
                  style={{ background: 'var(--otv-warning-soft, var(--otv-surface-2))', color: 'var(--otv-warning, var(--otv-text-1))' }}
                >
                  {isZh ? `${outdatedCount} 需修复同步` : `${outdatedCount} Needs Sync`}
                </span>
              )}
            </div>
            <div className="otv-subtle" style={{ fontSize: 'var(--od-text-sm)', marginTop: 'var(--od-space-2)' }}>
              {isZh
                ? `客户端升级或移动目录后自动自愈同步启动器与全部 ${availableSkillCount} 个内置导演 Skills；支持随时一键断开且不影响其他 MCP。`
                : `Automatically heals launcher paths and syncs all ${availableSkillCount} bundled Skills on desktop launch/upgrade; disconnect cleanly anytime without affecting sibling MCP servers.`}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)', flexWrap: 'wrap' }}>
            <Tabs
              variant="pill"
              size="sm"
              value={setupTransport}
              onValueChange={(value) => setSetupTransport(value as 'stdio' | 'http')}
            >
              <TabsList aria-label="Default MCP Transport">
                <TabsIndicator />
                <TabsTrigger value="stdio">
                  {isZh ? '受管 Stdio' : 'Managed Stdio'}
                </TabsTrigger>
                <TabsTrigger value="http">HTTP (:{endpointPort})</TabsTrigger>
              </TabsList>
            </Tabs>
            {connectedCount > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={syncingAll}
                disabled={anyHostBusy}
                icon={syncingAll ? undefined : <RefreshCw size={13} aria-hidden="true" />}
                onClick={() => void syncAllHosts()}
                data-testid="mcp-sync-all-btn"
              >
                <span>{isZh ? '同步全部宿主' : 'Sync All Hosts'}</span>
              </Button>
            )}
          </div>
        </div>

        {syncNotice && (
          <Alert
            variant={syncNotice.ok ? 'success' : 'error'}
            className="w-full"
            description={syncNotice.message}
          />
        )}

        <div className="otv-grid-3">
          {matrixClients.map((client) => {
            const conn = client.connection;
            const status = conn?.status ?? 'not_installed';
            const detected =
              detectedAgentIds.has(client.hostId ?? '') || detectedAgentIds.has(client.id);
            const deeplink =
              setupTransport === 'http'
                ? client.httpDeeplinkUrl ?? client.deeplinkUrl
                : client.stdioDeeplinkUrl ?? client.deeplinkUrl;
            const isBusy =
              installingHostId === client.id ||
              deeplinkingHostId === client.id ||
              uninstallingHostId === client.id;
            const installedSkillCount = conn?.installedSkills?.length ?? 0;

            return (
              <div
                key={client.id}
                data-testid={`mcp-host-card-${client.hostId ?? client.id}`}
                style={{
                  padding: 'var(--od-space-12)',
                  borderRadius: 'var(--od-radius-lg)',
                  background: 'var(--otv-surface-2)',
                  border: '1px solid var(--otv-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--od-space-8)',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-5)' }}>
                  <div className="otv-form-row" style={{ gap: 'var(--od-space-6)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)', minWidth: 0 }}>
                      <strong style={{ fontSize: 'var(--od-text-md)' }}>{client.name}</strong>
                      {detected && (
                        <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
                          {isZh ? '本机已装' : 'Detected'}
                        </span>
                      )}
                    </div>
                    <span
                      className={`otv-badge ${
                        status === 'connected' || status === 'handoff_ready'
                          ? 'otv-badge-success'
                          : ''
                      }`}
                      style={
                        status === 'outdated'
                          ? {
                              background: 'var(--otv-warning-soft, var(--otv-surface-3))',
                              color: 'var(--otv-warning, var(--otv-text-1))',
                            }
                          : undefined
                      }
                    >
                      {status === 'connected'
                        ? isZh
                          ? `已连接 · ${(conn?.transport ?? 'stdio').toUpperCase()}`
                          : `Connected · ${(conn?.transport ?? 'stdio').toUpperCase()}`
                        : status === 'handoff_ready'
                          ? isZh
                            ? `已就绪 · ${(conn?.transport ?? 'stdio').toUpperCase()}`
                            : `Ready · ${(conn?.transport ?? 'stdio').toUpperCase()}`
                          : status === 'outdated'
                            ? isZh
                              ? '需修复同步'
                              : 'Needs Sync'
                            : status === 'external_conflict'
                              ? isZh
                                ? '外部配置'
                                : 'External'
                              : isZh
                                ? '未连接'
                                : 'Not Connected'}
                    </span>
                  </div>

                  <div
                    className="otv-subtle"
                    style={{
                      fontSize: 'var(--od-text-xs)',
                      fontFamily: 'var(--otv-font-mono)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={conn?.configFile ?? client.pathHint}
                  >
                    {client.pathHint}
                  </div>

                  <div className="otv-subtle" style={{ fontSize: 'var(--od-text-sm)', lineHeight: 1.4 }}>
                    {status === 'outdated'
                      ? localizeOutdatedReason(conn?.reason)
                      : status === 'external_conflict'
                        ? isZh
                          ? '检测到非 OpenTV 托管的同名配置，保留未覆盖。'
                          : 'Non-managed opentv entry detected; preserved untouched.'
                        : isZh
                          ? `内置 Skills：${installedSkillCount}/${availableSkillCount}`
                          : `Bundled Skills: ${installedSkillCount}/${availableSkillCount}`}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 'var(--od-space-6)', flexWrap: 'wrap', alignItems: 'center' }}>
                  {client.supportsOneClickSetup !== false && status !== 'external_conflict' && (
                    <Button
                      type="button"
                      variant={status === 'connected' ? 'secondary' : 'primary'}
                      size="sm"
                      loading={installingHostId === client.id}
                      disabled={anyHostBusy || Boolean(mcpConfig?.translocated)}
                      icon={
                        installingHostId === client.id ? undefined : (
                          <Download size={12} aria-hidden="true" />
                        )
                      }
                      onClick={() => void installToHost(client)}
                    >
                      <span>
                        {status === 'outdated'
                          ? isZh
                            ? '一键修复'
                            : 'Repair'
                          : status === 'connected'
                            ? isZh
                              ? '重新同步'
                              : 'Resync'
                            : isZh
                              ? '一键连接'
                              : 'Connect'}
                      </span>
                    </Button>
                  )}

                  {deeplink && status !== 'external_conflict' && (
                    <Button
                      type="button"
                      variant={client.supportsOneClickSetup === false ? 'primary' : 'secondary'}
                      size="sm"
                      loading={deeplinkingHostId === client.id}
                      disabled={anyHostBusy || Boolean(mcpConfig?.translocated)}
                      icon={
                        deeplinkingHostId === client.id ? undefined : (
                          <ExternalLink size={12} aria-hidden="true" />
                        )
                      }
                      onClick={() => void openHostDeeplink(client)}
                    >
                      <span>{isZh ? `唤起 ${client.name}` : `Open ${client.name}`}</span>
                    </Button>
                  )}

                  {(status === 'connected' || status === 'outdated' || status === 'handoff_ready') && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={uninstallingHostId === client.id}
                      disabled={anyHostBusy}
                      icon={
                        uninstallingHostId === client.id ? undefined : (
                          <Unplug size={12} aria-hidden="true" />
                        )
                      }
                      onClick={() => void uninstallFromHost(client)}
                    >
                      <span>{isZh ? '断开' : 'Disconnect'}</span>
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => setActiveClientId(client.id)}
                  >
                    <span>{isZh ? '详情' : 'Config'}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Endpoint & Stdio Bar */}
      <div className="otv-grid-2">
        <div className="otv-card otv-card-pad" style={{ gap: 10 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{t.plugins.mcpEndpoint}</div>
          <div className="otv-kv-copy">
            <code title={endpointUrl}>{endpointUrl}</code>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              icon={copiedId === 'endpoint' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              onClick={() => void copyText('endpoint', endpointUrl)}
            >
              <span>{copiedId === 'endpoint' ? t.app.copied : t.app.copy}</span>
            </Button>
          </div>
        </div>

        <div className="otv-card otv-card-pad" style={{ gap: 10 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>{t.plugins.stdioCommand}</div>
          <div className="otv-kv-copy">
            <code title={stdioCmd}>{stdioCmd}</code>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              icon={copiedId === 'stdio' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              onClick={() => void copyText('stdio', stdioCmd)}
            >
              <span>{copiedId === 'stdio' ? t.app.copied : t.app.copy}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Unified Tabbed MCP Client Setup Card */}
      {activeClient && (
        <section className="otv-card otv-card-pad" style={{ gap: 14 }}>
          <div className="otv-form-row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <Plug size={15} className="otv-accent-text" />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>
                  {isZh ? '一键接入外部编码 Agent（MCP）' : 'Connect External Coding Agents (MCP)'}
                </div>
                {activeClient.pathHint && (
                  <div className="otv-subtle" style={{ fontSize: 11.5, marginTop: 1 }}>
                    {isZh ? '配置位置：' : 'Config target: '}
                    <span style={{ fontFamily: 'var(--otv-font-mono)' }}>{activeClient.pathHint}</span>
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Tabs
                variant="pill"
                size="sm"
                value={setupTransport}
                onValueChange={(value) => setSetupTransport(value as 'stdio' | 'http')}
              >
                <TabsList aria-label="MCP Transport">
                  <TabsIndicator />
                  <TabsTrigger value="stdio">
                    {isZh ? '受管 Stdio' : 'Managed Stdio'}
                  </TabsTrigger>
                  <TabsTrigger value="http">HTTP (:{endpointPort})</TabsTrigger>
                </TabsList>
              </Tabs>
              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={installingHostId === activeClient.id}
                disabled={anyHostBusy || Boolean(mcpConfig?.translocated)}
                icon={installingHostId === activeClient.id ? undefined : <Download size={13} aria-hidden="true" />}
                onClick={() => void installToHost(activeClient)}
                data-testid="mcp-install-host-btn"
              >
                <span>
                  {isZh
                    ? installingHostId === activeClient.id
                      ? '写入中...'
                      : activeClient.supportsOneClickSetup === false
                        ? '生成受管启动器'
                        : '一键写入配置'
                    : installingHostId === activeClient.id
                      ? 'Installing...'
                      : activeClient.supportsOneClickSetup === false
                        ? 'Prepare Launcher'
                        : 'One-Click Install'}
                </span>
              </Button>
              {activeDeeplinkUrl && activeClient.connection?.status !== 'external_conflict' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  loading={deeplinkingHostId === activeClient.id}
                  disabled={anyHostBusy || Boolean(mcpConfig?.translocated)}
                  icon={
                    deeplinkingHostId === activeClient.id ? undefined : (
                      <ExternalLink size={13} aria-hidden="true" />
                    )
                  }
                  onClick={() => void openHostDeeplink(activeClient)}
                  data-testid="mcp-deeplink-btn"
                >
                  <span>{isZh ? `唤起 ${activeClient.name}` : `Install in ${activeClient.name}`}</span>
                </Button>
              )}
              {(activeClient.connection?.status === 'connected' ||
                activeClient.connection?.status === 'outdated' ||
                activeClient.connection?.status === 'handoff_ready') && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    loading={uninstallingHostId === activeClient.id}
                    disabled={anyHostBusy}
                    icon={
                      uninstallingHostId === activeClient.id ? undefined : (
                        <Unplug size={13} aria-hidden="true" />
                      )
                    }
                    onClick={() => void uninstallFromHost(activeClient)}
                    data-testid="mcp-uninstall-host-btn"
                  >
                    <span>{isZh ? '断开连接' : 'Disconnect'}</span>
                  </Button>
                )}
              <Button
                type="button"
                variant="secondary"
                size="lg"
                icon={copiedId === activeClient.id ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                onClick={() => void copyText(activeClient.id, activeConfigText)}
              >
                <span>{copiedId === activeClient.id ? t.app.copied : t.plugins.copyConfig}</span>
              </Button>
            </div>
          </div>

          <Tabs
            variant="pill"
            size="sm"
            value={activeClient.id}
            onValueChange={(value) => setActiveClientId(String(value))}
            className="otv-od-tabs-wrap"
          >
            <TabsList aria-label="MCP Clients">
              {clients.map((client) => (
                <TabsTrigger key={client.id} value={client.id}>
                  {client.name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {activeSetupCommand && (
            <div className="otv-kv-copy">
              <code title={activeSetupCommand}>{activeSetupCommand}</code>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                icon={copiedId === `cmd-${activeClient.id}` ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                onClick={() => void copyText(`cmd-${activeClient.id}`, activeSetupCommand)}
              >
                <span>{copiedId === `cmd-${activeClient.id}` ? t.app.copied : isZh ? '复制命令' : 'Copy CLI'}</span>
              </Button>
            </div>
          )}

          {activeClient.pluginInstallCommand && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-4)' }}>
              <div className="otv-subtle" style={{ fontSize: 'var(--od-text-sm)' }}>
                {isZh
                  ? '或通过 2026 Agent Plugin 市场一次安装 MCP + Skills：'
                  : 'Or install MCP + Skills together via Agent Plugin Marketplace:'}
              </div>
              <div className="otv-kv-copy">
                <code title={activeClient.pluginInstallCommand}>{activeClient.pluginInstallCommand}</code>
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  icon={
                    copiedId === `plugin-${activeClient.id}` ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )
                  }
                  onClick={() =>
                    void copyText(`plugin-${activeClient.id}`, activeClient.pluginInstallCommand!)
                  }
                >
                  <span>
                    {copiedId === `plugin-${activeClient.id}`
                      ? t.app.copied
                      : isZh
                        ? '复制插件命令'
                        : 'Copy Plugin'}
                  </span>
                </Button>
              </div>
            </div>
          )}

          {hostInstallStatus[activeClient.id] && (
            <Alert
              variant={hostInstallStatus[activeClient.id]!.ok ? 'success' : 'error'}
              className="w-full"
              description={hostInstallStatus[activeClient.id]!.message}
            />
          )}

          <pre className="otv-code-block">{activeConfigText}</pre>
        </section>
      )}

      {/* Full Headless MCP Tool & Resource Catalog */}
      <section className="otv-card otv-card-pad" style={{ gap: 14 }} data-testid="mcp-tools-catalog">
        <div className="otv-form-row" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
              {isZh
                ? `Headless MCP 能力全景（${toolTotal} Tools · ${resources.length} Resources）`
                : `Headless MCP Tool & Resource Catalog (${toolTotal} Tools · ${resources.length} Resources)`}
            </h2>
            <div className="otv-subtle" style={{ fontSize: 12, marginTop: 2 }}>
              {isZh
                ? '覆盖建项目、导入本地素材、原子批量搭画布、执行与任务恢复、FFprobe 媒体验收与成片导出全流程。'
                : 'Complete programmable control across projects, local asset import, atomic canvas DAG authoring, job status, FFprobe checks, and MP4 export.'}
            </div>
          </div>
          <div style={{ position: 'relative', width: 280, maxWidth: '100%' }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--otv-text-subtle)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              className="otv-input"
              style={{ width: '100%', paddingLeft: 28, fontSize: 12, height: 32 }}
              value={toolSearch}
              onChange={(e) => setToolSearch(e.target.value)}
              placeholder={isZh ? '筛选工具（如 doctor / import / stitch）...' : 'Filter tools (doctor, import, stitch)...'}
              data-testid="mcp-tool-search"
            />
          </div>
        </div>

        <Tabs
          variant="pill"
          size="sm"
          value={toolCategory}
          onValueChange={(value) => setToolCategory(value as ToolFilterCategory)}
          className="otv-od-tabs-wrap"
        >
          <TabsList aria-label="MCP Tool Categories">
            {(Object.keys(CATEGORY_LABELS) as ToolFilterCategory[]).map((cat) => (
              <TabsTrigger key={cat} value={cat}>
                {isZh ? CATEGORY_LABELS[cat].zh : CATEGORY_LABELS[cat].en} ({mcpConfig?.tools ? categoryCounts[cat] : '—'})
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="otv-grid-2">
          {filteredTools.map((tool) => (
            <div
              key={tool.name}
              style={{
                padding: 12,
                borderRadius: 10,
                background: 'var(--otv-surface-2)',
                border: '1px solid var(--otv-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div className="otv-form-row" style={{ gap: 8 }}>
                <code style={{ fontSize: 'var(--od-text-md)', fontWeight: 600, color: 'var(--otv-text-1)' }}>
                  {tool.name}
                </code>
                <span
                  className={`otv-badge ${
                    tool.destructive
                      ? ''
                      : tool.readOnly
                        ? 'otv-badge-success'
                        : 'otv-badge-accent'
                  }`}
                  style={
                    tool.destructive
                      ? { background: 'var(--otv-danger-soft)', color: 'var(--otv-danger)' }
                      : undefined
                  }
                >
                  {tool.destructive
                    ? isZh
                      ? '删除'
                      : 'Destructive'
                    : tool.readOnly
                      ? isZh
                        ? '只读'
                        : 'Read'
                      : isZh
                        ? '读写'
                        : 'Write'}
                </span>
              </div>
              {tool.description && (
                <div className="otv-muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
                  {tool.description}
                </div>
              )}
              {tool.params && tool.params.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
                  {tool.params.slice(0, 6).map((param) => (
                    <span
                      key={param}
                      style={{
                        fontSize: 10.5,
                        fontFamily: 'var(--otv-font-mono)',
                        padding: '1px 6px',
                        borderRadius: 4,
                        background: 'var(--otv-surface-1)',
                        color: 'var(--otv-text-subtle)',
                        border: '1px solid var(--otv-border)',
                      }}
                    >
                      {param}
                    </span>
                  ))}
                  {tool.params.length > 6 && (
                    <span className="otv-subtle" style={{ fontSize: 10.5 }}>
                      +{tool.params.length - 6}
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* MCP Resources Strip */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>
            {isZh ? `MCP 内置资源（${resources.length}）` : `MCP Resources (${resources.length})`}
          </div>
          <div className="otv-grid-2">
            {resources.map((res) => (
              <div
                key={res.uri}
                style={{
                  padding: 10,
                  borderRadius: 8,
                  background: 'var(--otv-surface-2)',
                  border: '1px solid var(--otv-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div className="otv-form-row">
                  <code style={{ fontSize: 12, fontWeight: 600 }}>{res.uri}</code>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={copiedId === res.uri ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    onClick={() => void copyText(res.uri, res.uri)}
                  >
                    <span>{copiedId === res.uri ? t.app.copied : t.app.copy}</span>
                  </Button>
                </div>
                {res.description && (
                  <div className="otv-subtle" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
                    {res.description}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Local Agent CLI Status */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{t.plugins.localAgents}</h2>
        <div className="otv-grid-3">
          {localAgents.map((agent) => (
            <div key={agent.id} className="otv-card otv-card-pad" style={{ gap: 8 }}>
              <div className="otv-form-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <Terminal size={14} className="otv-accent-text" />
                  <span style={{ fontWeight: 600 }}>{agent.label}</span>
                </div>
                <span className={`otv-badge ${agent.installed ? 'otv-badge-success' : ''}`}>
                  {agent.installed ? t.plugins.installed : t.plugins.notInstalled}
                </span>
              </div>
              <div className="otv-subtle" style={{ fontSize: 11, fontFamily: 'var(--otv-font-mono)' }}>
                {agent.bin} {agent.version ? `· ${agent.version}` : ''}
              </div>
              <div className="otv-muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
                {agent.description}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
