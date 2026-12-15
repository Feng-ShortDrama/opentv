import { useEffect, useState } from 'react';
import { Play, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { useNavigate } from 'react-router';
import type { WorkflowTemplate } from '@shared/types';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { FeaturedTemplateWall } from './FeaturedTemplateWall';

export function CommunityView() {
  const t = useI18n();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const templates = useAppStore((s) => s.templates);
  const refreshTemplates = useAppStore((s) => s.refreshTemplates);
  const createProjectFromTemplate = useAppStore((s) => s.createProjectFromTemplate);
  const deleteTemplate = useAppStore((s) => s.deleteTemplate);
  const pushToast = useAppStore((s) => s.pushToast);

  const projectsLoaded = useAppStore((s) => s.projectsLoaded);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const busy = openingId !== null || !projectsLoaded;

  useEffect(() => {
    void refreshTemplates();
  }, [refreshTemplates]);

  const handleRemixServerTemplate = async (tpl: WorkflowTemplate) => {
    if (busy) return;
    setOpeningId(tpl.id);
    try {
      const created = await createProjectFromTemplate(tpl.id, tpl.name);
      const cid =
        useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
      pushToast(
        locale === 'zh-CN' ? `已复用模板「${tpl.name}」并创建本地项目` : `Created project from template "${tpl.name}"`,
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to instantiate template', 'error');
    } finally {
      setOpeningId(null);
    }
  };

  const customTemplates = templates.filter((tpl) => !tpl.builtin);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-24)' }} data-testid="featured-view">
      <FeaturedTemplateWall
        variant="page"
        busy={busy}
        openingCaseId={openingId}
        onOpeningChange={setOpeningId}
        headerRight={
          <Button
            type="button"
            variant="secondary"
            size="lg"
            icon={<RefreshCw size={14} aria-hidden="true" />}
            onClick={() => void refreshTemplates()}
          >
            <span>{t.app.refresh}</span>
          </Button>
        }
      />

      {customTemplates.length > 0 && (
        <section className="otv-featured-section">
          <div className="otv-form-row" style={{ flexWrap: 'wrap' }}>
            <h2 className="otv-featured-home-heading">
              {locale === 'zh-CN' ? '我的自定义模板' : 'My Custom Templates'}
            </h2>
          </div>

          <div className="otv-grid-2">
            {customTemplates.map((tpl) => (
              <div key={tpl.id} className="otv-card otv-card-pad" style={{ gap: 'var(--od-space-12)' }}>
                <div className="otv-form-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-8)', minWidth: 0 }}>
                    <Sparkles size={16} style={{ color: 'var(--otv-accent-text)', flexShrink: 0 }} />
                    <strong
                      style={{
                        fontSize: 'var(--od-text-body)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {tpl.name}
                    </strong>
                  </div>
                  <span className="otv-badge otv-badge-cyan">
                    {tpl.nodeCount ?? tpl.nodes.length} {locale === 'zh-CN' ? '节点' : 'nodes'}
                  </span>
                </div>

                <p className="otv-muted" style={{ margin: 0, fontSize: 'var(--od-text-sm)' }}>
                  {tpl.description}
                </p>

                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)', flexWrap: 'wrap' }}>
                  <span className="otv-badge">{tpl.aspectRatio}</span>
                  {tpl.tags
                    .filter((tag) => tag !== tpl.aspectRatio)
                    .map((tag) => (
                      <span key={tag} className="otv-badge">{tag}</span>
                    ))}
                  <span className="otv-badge otv-badge-accent">
                    {locale === 'zh-CN' ? '我的模板' : 'Custom'}
                  </span>
                </div>

                <div className="otv-form-row" style={{ marginTop: 'var(--od-space-4)' }}>
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    disabled={busy}
                    loading={openingId === tpl.id}
                    icon={openingId === tpl.id ? undefined : <Play size={13} aria-hidden="true" />}
                    onClick={() => void handleRemixServerTemplate(tpl)}
                    data-testid={`remix-template-${tpl.id}`}
                  >
                    <span>{locale === 'zh-CN' ? '一键复用 / Remix' : 'Remix in Canvas'}</span>
                  </Button>
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={() => void deleteTemplate(tpl.id)}
                    title={t.app.delete}
                    aria-label={t.app.delete}
                    icon={<Trash2 size={14} aria-hidden="true" />}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
