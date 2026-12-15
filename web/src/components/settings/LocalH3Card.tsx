import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Cpu,
  HardDrive,
  Loader2,
  Play,
  Plug,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import type { LocalH3DoctorReport } from '@shared/types';
import { api } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

interface LocalH3LaunchLogState {
  running: boolean;
  pid?: number;
  exitCode: number | null;
  command?: string;
  logPath: string;
  startedAt?: string;
  progressPercent?: number;
  progressDetail?: string;
  lines: string[];
}

export function LocalH3Card() {
  const locale = useAppStore((s) => s.locale);
  const providers = useAppStore((s) => s.providers);
  const refreshProviders = useAppStore((s) => s.refreshProviders);
  const refreshModels = useAppStore((s) => s.refreshModels);
  const pushToast = useAppStore((s) => s.pushToast);

  const isZh = locale === 'zh-CN';

  const [report, setReport] = useState<LocalH3DoctorReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [launchState, setLaunchState] = useState<LocalH3LaunchLogState | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [useCnMirror, setUseCnMirror] = useState(isZh);
  const [showCommands, setShowCommands] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const pollCountRef = useRef(0);
  const wasLaunchingRef = useRef(false);

  const loadStatus = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.getLocalH3Status(refresh);
      setReport(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLaunchLogs = useCallback(async () => {
    try {
      const next = await api.getLocalH3Logs();
      setLaunchState(next);
      if (next.running) {
        setShowLogs(true);
      }
      if (wasLaunchingRef.current && !next.running) {
        // Script just finished installing/starting — re-probe live services & refresh models immediately
        await loadStatus(true);
        await Promise.all([refreshProviders(), refreshModels()]);
      }
      wasLaunchingRef.current = next.running;
    } catch {
      // ignore transient poll failures
    }
  }, [loadStatus, refreshModels, refreshProviders]);

  useEffect(() => {
    void loadStatus(false);
    void loadLaunchLogs();
  }, [loadLaunchLogs, loadStatus]);

  useEffect(() => {
    if (!launchState?.running) return;
    pollCountRef.current = 0;
    const timer = window.setInterval(() => {
      pollCountRef.current += 1;
      void loadLaunchLogs();
      if (pollCountRef.current % 3 === 0) {
        void loadStatus(true);
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [launchState?.running, loadLaunchLogs, loadStatus]);

  const localProvider = providers.find((p) => p.kind === 'local-video' && p.enabled);
  const runningService = report?.services.find((s) => s.running);
  const isRunning = Boolean(report?.activeEndpoint || runningService);
  const isLaunching = Boolean(starting || launchState?.running);
  const launchFailed = Boolean(
    !isLaunching && !isRunning && launchState?.exitCode !== null && launchState?.exitCode !== undefined && launchState.exitCode !== 0,
  );
  const activeEngine = report?.activeEngine ?? runningService?.engine;
  const activeEndpoint = report?.activeEndpoint ?? runningService?.endpoint;

  const handleConnect = async () => {
    if (!activeEndpoint && !activeEngine) return;
    setConnecting(true);
    try {
      const res = await api.connectLocalH3({
        baseUrl: activeEndpoint,
        engine: activeEngine,
      });
      setReport(res.report);
      await Promise.all([refreshProviders(), refreshModels()]);
      pushToast(
        isZh
          ? `已接入本地 MiniMax H3 (${activeEngine ?? 'local'})`
          : `Connected local MiniMax H3 (${activeEngine ?? 'local'})`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : isZh ? '接入本地服务失败' : 'Failed to connect local service',
        'error',
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleStartScript = async () => {
    setStarting(true);
    try {
      const engineParam =
        report?.recommendedEngine === 'comfyui' ||
        report?.recommendedEngine === 'freevideo' ||
        report?.recommendedEngine === 'h3c'
          ? report.recommendedEngine
          : 'auto';
      const res = await api.startLocalH3({
        mirror: useCnMirror ? 'cn' : 'default',
        engine: engineParam,
      });
      setShowLogs(true);
      wasLaunchingRef.current = true;
      await loadLaunchLogs();
      pushToast(
        res.alreadyRunning
          ? isZh
            ? '本地 MiniMax H3 正在后台下载/启动中，下方可实时查看进度'
            : 'Local MiniMax H3 is already installing/starting in background.'
          : isZh
            ? '已开始后台安装/启动本地 MiniMax H3，下方将实时刷新进度与日志'
            : 'Started local MiniMax H3 in background; live progress is shown below.',
        'info',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : isZh ? '启动脚本失败' : 'Failed to launch start script',
        'error',
      );
    } finally {
      setStarting(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1600);
    } catch {
      pushToast(isZh ? '复制失败，请手动选中命令' : 'Copy failed; please copy manually', 'warning');
    }
  };

  const formatGpuBadge = (r: LocalH3DoctorReport): string => {
    const hw = r.hardware;
    if (hw.gpuVendor === 'nvidia') {
      const vram = hw.vramGb !== undefined ? ` · ${hw.vramGb} GB VRAM` : '';
      const cap = hw.computeCapability ? ` (SM ${hw.computeCapability})` : '';
      return `${hw.gpuName || 'NVIDIA GPU'}${vram}${cap}`;
    }
    if (hw.appleSilicon) {
      return `${hw.gpuName || 'Apple Silicon'} · ${hw.totalRamGb} GB Unified RAM`;
    }
    return `${hw.cpuModel || hw.arch} · ${hw.totalRamGb} GB RAM`;
  };

  const setupCmd = report
    ? useCnMirror
      ? report.cnSetupCommand
      : report.setupCommand
    : '';

  return (
    <div
      className="otv-card otv-card-pad"
      style={{ background: 'var(--otv-surface-2)', gap: 12 }}
      data-testid="local-h3-card"
    >
      {/* Header Row */}
      <div className="otv-form-row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Cpu size={15} className="otv-accent-text" />
            <strong style={{ fontSize: 14 }}>
              {isZh ? '本地免费部署 MiniMax H3' : 'Local MiniMax H3 (Free)'}
            </strong>
            {report && (
              <span
                className={`otv-badge ${
                  isRunning
                    ? 'otv-badge-success'
                    : isLaunching
                      ? 'otv-badge-warning'
                      : launchFailed
                        ? 'otv-badge-danger'
                        : report.canRunLocally
                          ? 'otv-badge-cyan'
                          : 'otv-badge-gold'
                }`}
              >
                {isRunning
                  ? isZh
                    ? `运行中 · ${activeEngine}`
                    : `Running · ${activeEngine}`
                  : isLaunching
                    ? isZh
                      ? `安装 / 启动中${launchState?.progressPercent !== undefined ? ` · ${launchState.progressPercent}%` : '...'}`
                      : `Installing / Starting${launchState?.progressPercent !== undefined ? ` · ${launchState.progressPercent}%` : '...'}`
                    : launchFailed
                      ? isZh
                        ? `启动异常 (code ${launchState?.exitCode})`
                        : `Launch failed (${launchState?.exitCode})`
                      : report.canRunLocally
                        ? isZh
                          ? '硬件达标 · 未启动'
                          : 'Ready · Stopped'
                        : isZh
                          ? '推荐使用云端'
                          : 'Cloud Recommended'}
              </span>
            )}
            {localProvider && (
              <span className="otv-badge otv-badge-success">
                {isZh ? '已接入 OpenTV' : 'Connected'}
              </span>
            )}
          </div>
          <div className="otv-muted" style={{ fontSize: 12, marginTop: 3, overflowWrap: 'anywhere' }}>
            {loading && !report
              ? isZh
                ? '正在检测本机显卡、内存与本地推理服务...'
                : 'Probing local GPU, memory, and inference services...'
              : error
                ? error
                : report?.summary}
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="otv-btn"
            disabled={loading}
            onClick={() => {
              void loadStatus(true);
              void loadLaunchLogs();
            }}
            data-testid="local-h3-rescan-btn"
          >
            <RefreshCw size={13} />
            <span>{isZh ? '重新检测' : 'Re-scan'}</span>
          </button>

          {report && isRunning && (
            <button
              type="button"
              className="otv-btn otv-btn-primary"
              disabled={connecting}
              onClick={() => void handleConnect()}
              data-testid="local-h3-connect-btn"
            >
              <Plug size={13} />
              <span>
                {connecting
                  ? isZh
                    ? '接入中...'
                    : 'Connecting...'
                  : localProvider
                    ? isZh
                      ? '重新同步本地模型'
                      : 'Re-sync Local Models'
                    : isZh
                      ? '一键接入本地服务'
                      : 'Connect Local Service'}
              </span>
            </button>
          )}

          {report && report.canRunLocally && !isRunning && (
            <button
              type="button"
              className="otv-btn otv-btn-primary"
              disabled={isLaunching}
              onClick={() => void handleStartScript()}
              data-testid="local-h3-start-btn"
            >
              {isLaunching ? (
                <Loader2 size={13} className="otv-spin" />
              ) : (
                <Play size={13} />
              )}
              <span>
                {isLaunching
                  ? isZh
                    ? `后台安装 / 启动中${launchState?.progressPercent !== undefined ? ` (${launchState.progressPercent}%)` : '...'}`
                    : `Starting${launchState?.progressPercent !== undefined ? ` (${launchState.progressPercent}%)` : '...'}`
                  : launchFailed
                    ? isZh
                      ? '重试一键启动'
                      : 'Retry Launch'
                    : isZh
                      ? '一键启动脚本'
                      : 'Launch Local H3'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Hardware & Runtime Badges */}
      {report && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="otv-badge">
            <Cpu size={11} />
            <span>{formatGpuBadge(report)}</span>
          </span>
          <span className="otv-badge">
            <HardDrive size={11} />
            <span>
              {isZh
                ? `可用磁盘 ${report.hardware.freeDiskGb} GB`
                : `Free SSD ${report.hardware.freeDiskGb} GB`}
            </span>
          </span>
          {activeEndpoint && (
            <span className="otv-badge otv-badge-cyan" style={{ fontFamily: 'var(--otv-font-mono)' }}>
              {activeEndpoint}
            </span>
          )}
        </div>
      )}

      {/* Hardware insufficient friendly inline fallback note (no modal / no nag) */}
      {report && !report.canRunLocally && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            padding: '10px 12px',
            borderRadius: 'var(--otv-radius-sm)',
            background: 'var(--otv-inset)',
            fontSize: 12,
          }}
        >
          <Cloud size={15} style={{ marginTop: 1, flexShrink: 0 }} className="otv-accent-text" />
          <div className="otv-muted">
            {isZh ? (
              <>
                本机暂未达到本地运行门槛（建议 <strong>NVIDIA &gt;= 8GB 显存 Compute 8.0+</strong> 或{' '}
                <strong>Apple Silicon &gt;= 24GB 统一内存</strong>）。你可以直接使用云端{' '}
                <code>minimax/h3-developer</code>（约 <strong>$0.015/s</strong>），无需本地部署。
              </>
            ) : (
              <>
                This machine is below the recommended local threshold (<strong>NVIDIA &gt;= 8GB VRAM SM 8.0+</strong>{' '}
                or <strong>Apple Silicon &gt;= 24GB unified RAM</strong>). You can seamlessly use cloud{' '}
                <code>minimax/h3-developer</code> (<strong>$0.015/s</strong>) with zero local setup.
              </>
            )}
          </div>
        </div>
      )}

      {/* Live background launch progress & terminal tail */}
      {launchState && (launchState.running || launchState.lines.length > 0) && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: '10px 12px',
            borderRadius: 'var(--otv-radius-sm)',
            background: 'var(--otv-inset)',
            fontSize: 11.5,
          }}
        >
          <div className="otv-form-row" style={{ gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              {launchState.running ? (
                <Loader2 size={12} className="otv-spin otv-accent-text" />
              ) : (
                <Terminal size={12} className="otv-subtle" />
              )}
              <span style={{ fontWeight: 600 }}>
                {launchState.running
                  ? isZh
                    ? `后台正在安装 / 启动本地 H3${launchState.progressPercent !== undefined ? `（${launchState.progressPercent}%）` : '…'}`
                    : `Installing / starting local H3 in background${launchState.progressPercent !== undefined ? ` (${launchState.progressPercent}%)` : '...'}`
                  : isZh
                    ? '最近一次后台启动日志'
                    : 'Latest background launch log'}
              </span>
              {launchState.running && launchState.progressDetail && (
                <span className="otv-subtle" style={{ fontFamily: 'var(--otv-font-mono)', fontSize: 11 }}>
                  {launchState.progressDetail}
                </span>
              )}
            </div>
            <button
              type="button"
              className="otv-btn otv-btn-ghost"
              style={{ height: 22, padding: '0 6px', fontSize: 11 }}
              onClick={() => setShowLogs((v) => !v)}
            >
              <span>{showLogs ? (isZh ? '收起日志' : 'Hide log') : isZh ? '展开日志' : 'Show log'}</span>
              {showLogs ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          </div>
          {launchState.running && launchState.progressPercent !== undefined && (
            <div
              style={{
                height: 4,
                borderRadius: 999,
                background: 'var(--otv-border-subtle)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${launchState.progressPercent}%`,
                  height: '100%',
                  background: 'var(--otv-accent)',
                  transition: 'width 300ms ease',
                }}
              />
            </div>
          )}
          {showLogs && launchState.lines.length > 0 && (
            <pre
              className="otv-code-block"
              style={{
                margin: 0,
                maxHeight: 160,
                overflowY: 'auto',
                fontSize: 11,
                lineHeight: 1.45,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-all',
              }}
            >
              {launchState.lines.slice(-12).join('\n')}
            </pre>
          )}
        </div>
      )}

      {/* Collapsible inline setup & start commands */}
      {report && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="otv-form-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="otv-btn otv-btn-ghost"
              style={{ padding: '0 6px', height: 26 }}
              onClick={() => setShowCommands((v) => !v)}
              data-testid="local-h3-toggle-cmds"
            >
              <Terminal size={12} />
              <span>
                {isZh ? '安装与启动命令' : 'Setup & Start Commands'}
              </span>
              {showCommands ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11.5,
                cursor: 'pointer',
              }}
              className="otv-muted"
            >
              <input
                type="checkbox"
                checked={useCnMirror}
                onChange={(e) => setUseCnMirror(e.target.checked)}
                data-testid="local-h3-cn-mirror-toggle"
              />
              <span>{isZh ? '国内镜像 (--mirror cn)' : 'China Mirror (--mirror cn)'}</span>
            </label>
          </div>

          {showCommands && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="otv-form-row">
                  <span className="otv-subtle" style={{ fontSize: 11 }}>
                    {isZh ? '1. 首次一键安装（自动写入 OpenTV 配置）' : '1. One-time setup (auto-registers in OpenTV)'}
                  </span>
                  <button
                    type="button"
                    className="otv-btn otv-btn-ghost"
                    style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                    onClick={() => void handleCopy('setup', setupCmd)}
                  >
                    {copiedKey === 'setup' ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedKey === 'setup' ? (isZh ? '已复制' : 'Copied') : isZh ? '复制' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="otv-code-block">{setupCmd}</pre>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="otv-form-row">
                  <span className="otv-subtle" style={{ fontSize: 11 }}>
                    {isZh ? '2. 日常一键启动' : '2. Daily start'}
                  </span>
                  <button
                    type="button"
                    className="otv-btn otv-btn-ghost"
                    style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                    onClick={() => void handleCopy('start', report.startCommand)}
                  >
                    {copiedKey === 'start' ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedKey === 'start' ? (isZh ? '已复制' : 'Copied') : isZh ? '复制' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="otv-code-block">{report.startCommand}</pre>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
