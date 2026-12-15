import { useState } from 'react';
import { Archive, Download, Film, Scissors, X } from 'lucide-react';
import { Button, buttonClasses, buttonSizes } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { api } from '../../api/client';
import { useAppStore, useI18n } from '../../store/useAppStore';

export function ExportModal() {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const project = useAppStore((s) => s.getActiveProject());
  const projectAssets = useAppStore((s) => s.projectAssets);
  const stitchCanvas = useAppStore((s) => s.stitchCanvas);
  const closeModal = useAppStore((s) => s.closeModal);

  const [stitching, setStitching] = useState(false);

  if (!project) return null;

  const assets = projectAssets[project.id] ?? [];
  const finals = assets.filter((a) => a.category === 'final' || a.kind === 'video');

  const handleStitch = async () => {
    setStitching(true);
    try {
      await stitchCanvas({ aspectRatio: project.aspectRatio });
    } finally {
      setStitching(false);
    }
  };

  return (
    <div className="otv-modal-backdrop" onClick={closeModal} data-testid="export-modal">
      <div className="otv-modal otv-modal-sm" onClick={(e) => e.stopPropagation()}>
        <div className="otv-modal-header">
          <h2 className="otv-modal-title">{t.modals.exportTitle}</h2>
          <IconButton
            type="button"
            variant="ghost"
            size="md"
            aria-label={t.app.close}
            icon={<X size={16} aria-hidden="true" />}
            onClick={closeModal}
          />
        </div>

        <div className="otv-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="otv-card otv-card-pad" style={{ background: 'var(--otv-surface-2)', gap: 8 }}>
            <div className="otv-form-row">
              <div>
                <strong>{locale === 'zh-CN' ? 'FFmpeg 一键合成成片 MP4' : 'FFmpeg Final Cut Stitch'}</strong>
                <div className="otv-muted" style={{ fontSize: 12 }}>
                  {locale === 'zh-CN'
                    ? `自动将当前画布视频与配音合并为 ${project.aspectRatio} MP4`
                    : `Merge all canvas video clips and audio tracks into ${project.aspectRatio} MP4`}
                </div>
              </div>
              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={stitching}
                icon={<Scissors size={14} aria-hidden="true" />}
                onClick={() => void handleStitch()}
              >
                <span>{stitching ? (locale === 'zh-CN' ? '合成中...' : 'Stitching...') : (locale === 'zh-CN' ? '合成成片' : 'Stitch MP4')}</span>
              </Button>
            </div>
          </div>

          <div className="otv-card otv-card-pad" style={{ background: 'var(--otv-surface-2)', gap: 8 }}>
            <div className="otv-form-row">
              <div>
                <strong>{locale === 'zh-CN' ? '导出可迁移项目包 (.opentv.zip)' : 'Export Portable Bundle (.opentv.zip)'}</strong>
                <div className="otv-muted" style={{ fontSize: 12 }}>
                  {locale === 'zh-CN'
                    ? '包含画布 JSON、剧本、所有图片/视频/音频资产及 Agent 会话记录'
                    : 'Includes canvas JSON, scripts, media assets, and agent sessions'}
                </div>
              </div>
              <a
                data-odui-component="link-button"
                className={buttonClasses('secondary', buttonSizes.lg)}
                href={api.getExportProjectUrl(project.id)}
                download={`${project.name}.opentv.zip`}
              >
                <Archive size={14} aria-hidden="true" />
                <span>{locale === 'zh-CN' ? '下载 ZIP' : 'Download ZIP'}</span>
              </a>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>
              {locale === 'zh-CN' ? '项目视频输出列表' : 'Project Video Outputs'} ({finals.length})
            </strong>
            {finals.length === 0 ? (
              <div className="otv-subtle" style={{ fontSize: 12 }}>{t.app.empty}</div>
            ) : (
              finals.slice(0, 6).map((a) => {
                const url = a.url || api.getAssetFileUrl(project.id, a.relativePath);
                return (
                  <div
                    key={a.id}
                    className="otv-form-row"
                    style={{
                      padding: '8px 10px',
                      borderRadius: 'var(--otv-radius-sm)',
                      background: 'var(--otv-surface-2)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <Film size={14} className="otv-accent-text" />
                      <span className="otv-tab-label" style={{ fontSize: 12 }}>{a.name}</span>
                      {a.category === 'final' && <span className="otv-badge otv-badge-success">FINAL</span>}
                    </div>
                    <a
                      data-odui-component="link-button"
                      className={buttonClasses('secondary', buttonSizes.md)}
                      href={url}
                      download={a.name}
                    >
                      <Download size={13} aria-hidden="true" />
                      <span>MP4</span>
                    </a>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
