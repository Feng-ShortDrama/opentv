import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Cpu,
  HardDrive,
  Play,
  Plug,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import type { LocalH3DoctorReport } from '@shared/types';
import { api } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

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
  const [startLogPath, setStartLogPath] = useState<string | null>(null);
  const [useCnMirror, setUseCnMirror] = useState(isZh);
  const [showCommands, setShowCommands] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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

  useEffect(() => {
    void loadStatus(false);
  }, [loadStatus]);

  const localProvider = providers.find((p) => p.kind === 'local-video' && p.enabled);
  const runningService = report?.services.find((s) => s.running);
  const isRunning = Boolean(report?.activeEndpoint || runningService);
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
      setStartLogPath(res.logPath);
      pushToast(
        isZh
          ? '已在后台启动本地 MiniMax H3 脚本，稍后点击「重新检测」确认就绪'
          : 'Launched local MiniMax H3 script in background. Click Re-scan shortly.',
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
      <div className="otv-form-row" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div style={{ minWidth: 0 }}>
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
                    : report.canRunLocally
                      ? 'otv-badge-cyan'
                      : 'otv-badge-gold'
                }`}
              >
                {isRunning
                  ? isZh
                    ? `运行中 · ${activeEngine}`
                    : `Running · ${activeEngine}`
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
          <div className="otv-muted" style={{ fontSize: 12, marginTop: 3 }}>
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
            onClick={() => void loadStatus(true)}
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
              disabled={starting}
              onClick={() => void handleStartScript()}
              data-testid="local-h3-start-btn"
            >
              <Play size={13} />
              <span>
                {starting
                  ? isZh
                    ? '启动中...'
                    : 'Launching...'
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

      {/* Background launch log hint */}
      {startLogPath && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 'var(--otv-radius-sm)',
            background: 'var(--otv-inset)',
            fontSize: 11.5,
          }}
          className="otv-muted"
        >
          {isZh ? '后台脚本已启动，实时日志路径：' : 'Background launcher started. Log path: '}
          <code style={{ fontFamily: 'var(--otv-font-mono)' }}>{startLogPath}</code>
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
