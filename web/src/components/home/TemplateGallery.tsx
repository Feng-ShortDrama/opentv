import { useEffect, useState } from 'react';
import { ArrowRight, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { useNavigate } from 'react-router';
import type { WorkflowTemplate } from '@shared/types';
import { FEATURED_CANVAS_CASES, type FeaturedCanvasCase, type FeaturedCategory } from '../../data/featuredCases';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';
import { CardCover, defaultCover } from './CardCover';
import { PillRail } from './PillRail';

type GalleryItem = FeaturedCanvasCase & { deletable?: boolean };

function libraryItem(tpl: WorkflowTemplate): GalleryItem {
  return {
    id: tpl.id,
    serverTemplateId: tpl.id,
    kind: tpl.category === 'short-drama' || tpl.category === 'comic-drama' ? tpl.category : 'video',
    aspectRatio: tpl.aspectRatio,
    titleZh: tpl.name,
    titleEn: tpl.name,
    subtitleZh: tpl.builtin ? '内置模板' : '我的模板',
    subtitleEn: tpl.builtin ? 'Built-in template' : 'My template',
    cover: defaultCover(tpl.id),
    deletable: !tpl.builtin,
  };
}

export function TemplateGallery({ library = false }: { library?: boolean }) {
  const t = useI18n();
  const navigate = useNavigate();
  const isZh = useAppStore((s) => s.locale === 'zh-CN');
  const templates = useAppStore((s) => s.templates);
  const refreshTemplates = useAppStore((s) => s.refreshTemplates);
  const deleteTemplate = useAppStore((s) => s.deleteTemplate);
  const createProjectFromTemplate = useAppStore((s) => s.createProjectFromTemplate);
  const createProject = useAppStore((s) => s.createProject);
  const setNodes = useAppStore((s) => s.setNodes);
  const setEdges = useAppStore((s) => s.setEdges);
  const pushToast = useAppStore((s) => s.pushToast);
  const [category, setCategory] = useState<FeaturedCategory>('all');
  const [openingId, setOpeningId] = useState<string | null>(null);

  useEffect(() => {
    if (library) void refreshTemplates();
  }, [library, refreshTemplates]);

  const additional = library
    ? templates.filter((tpl) => !FEATURED_CANVAS_CASES.some((item) => item.serverTemplateId === tpl.id))
    : [];
  const items: GalleryItem[] = [...additional.map(libraryItem), ...FEATURED_CANVAS_CASES];
  const categories = [
    ['all', t.assets.all],
    ['short-drama', t.home.shortDrama],
    ['comic-drama', t.home.comicDrama],
    ['video', t.home.video],
  ] as const;

  const openTemplate = async (item: GalleryItem) => {
    if (openingId) return;
    setOpeningId(item.id);
    const title = isZh ? item.titleZh : item.titleEn;
    try {
      const created = item.serverTemplateId
        ? await createProjectFromTemplate(item.serverTemplateId, title)
        : await createProject({
            name: title,
            kind: item.kind,
            aspectRatio: item.aspectRatio,
            description: isZh ? item.subtitleZh : item.subtitleEn,
          });
      if (item.buildGraph) {
        const graph = item.buildGraph();
        setNodes(graph.nodes, false);
        setEdges(graph.edges, true);
      }
      const cid = useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
      pushToast(isZh ? `已创建「${title}」` : `Created “${title}”`, 'success');
    } catch {
      pushToast(isZh ? '暂时无法使用此模板，请重试' : 'Couldn’t use this template. Try again.', 'error');
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <section className="otv-template-gallery" data-testid={library ? 'featured-view' : 'home-featured-wall'}>
      <div className="otv-featured-header">
        {library ? (
          <h1 className="otv-page-title">{t.community.allTemplates}</h1>
        ) : (
          <h2>{t.community.featuredTitle}</h2>
        )}
        <PillRail variant="categories">
          {categories.map(([id, label]) => (
            <Button
              key={id}
              type="button"
              variant="plain"
              aria-pressed={category === id}
              className="otv-featured-tab"
              onClick={() => setCategory(id)}
            >
              {label}
            </Button>
          ))}
        </PillRail>
        {library ? (
          <IconButton
            type="button"
            variant="ghost"
            size="md"
            title={t.app.refresh}
            aria-label={t.app.refresh}
            icon={<RefreshCw size={14} aria-hidden="true" />}
            onClick={() => void refreshTemplates()}
          />
        ) : (
          <Button type="button" variant="ghost" size="lg" onClick={() => void navigate('/featured')}>
            <span>{t.community.allTemplates}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Button>
        )}
      </div>
      <div className="otv-grid-4">
        {items.filter((item) => category === 'all' || item.kind === category).map((item) => {
          const title = isZh ? item.titleZh : item.titleEn;
          const subtitle = isZh ? item.subtitleZh : item.subtitleEn;
          const opening = openingId === item.id;
          return (
            <div key={item.id} className="otv-template-item">
              <Button
                type="button"
                variant="plain"
                className="otv-featured-card"
                disabled={Boolean(openingId)}
                aria-busy={opening}
                onClick={() => void openTemplate(item)}
                data-testid={library && item.serverTemplateId
                  ? `remix-template-${item.serverTemplateId}`
                  : `featured-case-${item.id}`}
              >
                <span className="otv-featured-poster">
                  <CardCover src={item.cover} />
                  <span className="otv-featured-poster-cta">
                    {opening && <Loader2 size={13} className="otv-spin" aria-hidden="true" />}
                    {opening ? t.app.loading : t.community.oneClickUse}
                  </span>
                </span>
                <span className="otv-featured-meta">
                  <span className="otv-featured-title">{title}</span>
                  <span className="otv-featured-sub">{subtitle} · {item.aspectRatio}</span>
                </span>
              </Button>
              {item.deletable && (
                <IconButton
                  type="button"
                  variant="plain"
                  size="md"
                  className="otv-template-delete"
                  onClick={() => void deleteTemplate(item.id)}
                  title={t.app.delete}
                  aria-label={`${t.app.delete} ${title}`}
                  icon={<Trash2 size={14} aria-hidden="true" />}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
