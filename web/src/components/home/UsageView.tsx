import { useEffect } from 'react';
import { BarChart3, Coins, Layers, RefreshCw, Sparkles, TrendingDown } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { useNavigate } from 'react-router';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';

export function UsageView() {
  const t = useI18n();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const usageAnalytics = useAppStore((s) => s.usageAnalytics);
  const projects = useAppStore((s) => s.projects);
  const refreshUsageAnalytics = useAppStore((s) => s.refreshUsageAnalytics);

  useEffect(() => {
    void refreshUsageAnalytics();
  }, [refreshUsageAnalytics]);

  // Graceful local fallback summary if backend analytics hasn't loaded yet
  const summary = usageAnalytics ?? {
    totalCostUsd: projects.reduce((acc, p) => acc + (p.totalCostUsd ?? 0), 0),
    totalGenerations: 0,
    estimatedSeedanceBaselineUsd: 0,
    totalSavingsUsd: 0,
    savingsPercent: 0,
    byProject: projects.map((p) => ({
      projectId: p.id,
      projectName: p.name,
      costUsd: p.totalCostUsd ?? 0,
      generations: 0,
    })),
    byModality: {},
    byModel: [],
  };

  const modalityEntries = Object.entries(summary.byModality);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="usage-view">
      <div className="otv-form-row" style={{ flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{t.usage.title}</h1>
          <div className="otv-muted" style={{ fontSize: 12, marginTop: 4 }}>
            {t.usage.subtitle}
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="lg"
          icon={<RefreshCw size={14} aria-hidden="true" />}
          onClick={() => void refreshUsageAnalytics()}
        >
          <span>{t.app.refresh}</span>
        </Button>
      </div>

      {/* KPI Summary Cards */}
      <div className="otv-grid-4">
        <div className="otv-card otv-card-pad" style={{ gap: 6 }}>
          <div className="otv-muted" style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Coins size={13} />
            <span>{t.usage.totalSpend}</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>${summary.totalCostUsd.toFixed(4)}</div>
        </div>

        <div className="otv-card otv-card-pad" style={{ gap: 6 }}>
          <div className="otv-muted" style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={13} />
            <span>{t.usage.totalGenerations}</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{summary.totalGenerations}</div>
        </div>

        <div className="otv-card otv-card-pad" style={{ gap: 6 }}>
          <div className="otv-muted" style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}>
            <BarChart3 size={13} />
            <span>{t.usage.seedanceBaseline}</span>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>
            ${summary.estimatedSeedanceBaselineUsd.toFixed(4)}
          </div>
        </div>

        <div
          className="otv-card otv-card-pad"
          style={{ gap: 6, background: 'var(--otv-accent-soft)', borderColor: 'transparent' }}
        >
          <div className="otv-accent-text" style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 6, fontWeight: 500 }}>
            <TrendingDown size={13} />
            <span>{t.usage.totalSavings}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ fontSize: 22, fontWeight: 700, color: 'var(--otv-text-1)' }}>
              ${summary.totalSavingsUsd.toFixed(4)}
            </span>
            <span className="otv-badge otv-badge-success">
              <Sparkles size={11} />
              {summary.savingsPercent.toFixed(1)}%
            </span>
          </div>
        </div>
      </div>

      {/* Modality Breakdown */}
      <section className="otv-card otv-card-pad" style={{ gap: 12 }}>
        <strong style={{ fontSize: 14 }}>{t.usage.byModality}</strong>
        {modalityEntries.length === 0 ? (
          <div className="otv-muted" style={{ fontSize: 12 }}>{t.usage.noData}</div>
        ) : (
          <div className="otv-grid-4">
            {modalityEntries.map(([mod, stats]) => (
              <div
                key={mod}
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--otv-radius-sm)',
                  background: 'var(--otv-surface-2)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div className="otv-form-row">
                  <strong style={{ fontSize: 12, textTransform: 'uppercase' }}>{mod}</strong>
                  <span className="otv-badge">{stats.count}x</span>
                </div>
                <div style={{ fontSize: 15, fontWeight: 600 }}>${stats.costUsd.toFixed(4)}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="otv-grid-2">
        {/* Spend by Project */}
        <section className="otv-card otv-card-pad" style={{ gap: 10 }}>
          <strong style={{ fontSize: 14 }}>{t.usage.byProject}</strong>
          {summary.byProject.length === 0 ? (
            <div className="otv-muted" style={{ fontSize: 12 }}>{t.usage.noData}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {summary.byProject.map((row) => (
                <div
                  key={row.projectId}
                  className="otv-form-row"
                  style={{
                    padding: '8px 12px',
                    borderRadius: 'var(--otv-radius-sm)',
                    background: 'var(--otv-surface-2)',
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    const proj = projects.find((p) => p.id === row.projectId);
                    void navigate(
                      buildWorkspacePath(
                        row.projectId,
                        'canvas',
                        proj?.activeCanvasId ?? proj?.canvases?.[0]?.id,
                      ),
                    );
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: 12,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row.projectName}
                    </div>
                    <div className="otv-subtle" style={{ fontSize: 11 }}>
                      {row.generations} {locale === 'zh-CN' ? '次生成' : 'runs'}
                    </div>
                  </div>
                  <span className="otv-badge otv-badge-accent">${row.costUsd.toFixed(4)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Top Models */}
        <section className="otv-card otv-card-pad" style={{ gap: 10 }}>
          <strong style={{ fontSize: 14 }}>{t.usage.byModel}</strong>
          {summary.byModel.length === 0 ? (
            <div className="otv-muted" style={{ fontSize: 12 }}>{t.usage.noData}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {summary.byModel.slice(0, 10).map((m) => (
                <div
                  key={m.modelId}
                  className="otv-form-row"
                  style={{
                    padding: '8px 12px',
                    borderRadius: 'var(--otv-radius-sm)',
                    background: 'var(--otv-surface-2)',
                  }}
                >
                  <div
                    style={{
                      fontFamily: 'var(--otv-font-mono)',
                      fontSize: 11,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                    }}
                    title={m.modelId}
                  >
                    {m.modelId}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <span className="otv-badge">{m.count}x</span>
                    <span className="otv-badge otv-badge-gold">${m.costUsd.toFixed(4)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
