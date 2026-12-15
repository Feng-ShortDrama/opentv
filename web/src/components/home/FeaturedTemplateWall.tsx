import { useMemo, useState, type ReactNode } from 'react';
import { GitBranch, Loader2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { useNavigate } from 'react-router';
import {
  FEATURED_CANVAS_CASES,
  type FeaturedCanvasCase,
  type FeaturedCategory,
} from '../../data/featuredCases';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore } from '../../store/useAppStore';

interface FeaturedTemplateWallProps {
  variant?: 'home' | 'page';
  title?: string;
  subtitle?: string;
  headerRight?: ReactNode;
  testId?: string;
}

const CATEGORY_TABS = [
  { id: 'all', zh: '全部 (8)', en: 'All (8)' },
  { id: 'short-drama', zh: '竖屏短剧', en: 'Short Drama' },
  { id: 'comic-drama', zh: '国风漫剧', en: 'Motion Comic' },
  { id: 'workflow', zh: '进阶工作流', en: 'Workflows' },
] as const;

export function FeaturedTemplateWall({
  variant = 'home',
  title,
  subtitle,
  headerRight,
  testId,
}: FeaturedTemplateWallProps) {
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const templates = useAppStore((s) => s.templates);
  const createProject = useAppStore((s) => s.createProject);
  const createProjectFromTemplate = useAppStore((s) => s.createProjectFromTemplate);
  const setNodes = useAppStore((s) => s.setNodes);
  const setEdges = useAppStore((s) => s.setEdges);
  const pushToast = useAppStore((s) => s.pushToast);

  const [featuredCategory, setFeaturedCategory] = useState<FeaturedCategory>('all');
  const [openingCaseId, setOpeningCaseId] = useState<string | null>(null);

  const featuredItems = useMemo<FeaturedCanvasCase[]>(() => {
    const serverById = new Map(templates.map((tpl) => [tpl.id, tpl]));
    const mappedPrism: FeaturedCanvasCase[] = templates
      .filter((tpl) => tpl.source === 'prism')
      .map((tpl) => {
        const category: Exclude<FeaturedCategory, 'all'> =
          tpl.category === 'short-drama' || tpl.category === 'comic-drama'
            ? tpl.category
            : 'workflow';
        const kind: FeaturedCanvasCase['kind'] =
          tpl.kind ??
          (tpl.category === 'comic-drama'
            ? 'comic-drama'
            : tpl.category === 'short-drama'
              ? 'short-drama'
              : 'video');
        return {
          id: tpl.id,
          serverTemplateId: tpl.id,
          category,
          kind,
          aspectRatio: tpl.aspectRatio,
          titleZh: tpl.name,
          titleEn: tpl.i18n?.['en-US']?.name ?? tpl.name,
          subtitleZh: tpl.description,
          subtitleEn: tpl.i18n?.['en-US']?.description ?? tpl.description,
          badgeZh: tpl.badge ?? '官方模板',
          badgeEn: tpl.i18n?.['en-US']?.badge ?? tpl.badge ?? 'Featured',
          nodeCount: tpl.nodeCount ?? tpl.nodes.length,
          estCost: tpl.estCost ?? '~$0.25',
          posterGradient: tpl.posterGradient ?? 'var(--otv-elevated)',
          posterAccent: tpl.posterAccent ?? 'var(--od-brand-primary)',
          posterTagZh: tpl.posterTag ?? tpl.tags[0] ?? '模板',
          posterTagEn: tpl.i18n?.['en-US']?.posterTag ?? tpl.posterTag ?? 'TEMPLATE',
          coverImage: tpl.coverImageUrl,
        };
      });

    const prismIds = new Set(mappedPrism.map((item) => item.serverTemplateId));
    const fallbackItems = FEATURED_CANVAS_CASES.filter(
      (item) => !item.serverTemplateId || !prismIds.has(item.serverTemplateId),
    ).map((item) => {
      const matched = item.serverTemplateId ? serverById.get(item.serverTemplateId) : undefined;
      if (!matched?.coverImageUrl) return item;
      return {
        ...item,
        coverImage: matched.coverImageUrl,
      };
    });

    return [...mappedPrism, ...fallbackItems];
  }, [templates]);

  const visibleFeaturedCases = featuredItems.filter(
    (c) => featuredCategory === 'all' || c.category === featuredCategory,
  );

  const handleOpenFeaturedCase = async (item: FeaturedCanvasCase) => {
    if (openingCaseId) return;
    setOpeningCaseId(item.id);
    try {
      const caseTitle = locale === 'zh-CN' ? item.titleZh : item.titleEn;
      let created;
      if (item.serverTemplateId) {
        created = await createProjectFromTemplate(item.serverTemplateId, caseTitle);
      } else {
        created = await createProject({
          name: caseTitle,
          kind: item.kind,
          aspectRatio: item.aspectRatio,
          description: locale === 'zh-CN' ? item.subtitleZh : item.subtitleEn,
        });
        if (item.buildGraph) {
          const graph = item.buildGraph();
          setNodes(graph.nodes, false);
          setEdges(graph.edges, true);
        }
      }
      const cid =
        useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
      pushToast(
        locale === 'zh-CN'
          ? `已打开「${caseTitle}」，可直接微调或运行`
          : `Opened "${caseTitle}" in canvas`,
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to open template', 'error');
    } finally {
      setOpeningCaseId(null);
    }
  };

  const resolvedTitle =
    title ??
    (locale === 'zh-CN'
      ? '创作精选 · 一键试跑短漫剧画布'
      : 'Featured · One-Click Short Drama & Comic Canvases');

  const categoryTabs = (
    <div className="otv-featured-tabs">
      {CATEGORY_TABS.map((tab) => (
        <Button
          key={tab.id}
          type="button"
          variant="plain"
          className={`otv-featured-tab ${featuredCategory === tab.id ? 'active' : ''}`}
          onClick={() => setFeaturedCategory(tab.id)}
        >
          {tab.id === 'all'
            ? locale === 'zh-CN'
              ? `全部 (${featuredItems.length})`
              : `All (${featuredItems.length})`
            : locale === 'zh-CN'
              ? tab.zh
              : tab.en}
        </Button>
      ))}
    </div>
  );

  return (
    <section className="otv-featured-section" data-testid={testId}>
      {variant === 'page' ? (
        <>
          <div className="otv-featured-page-header">
            <div>
              <h1 className="otv-featured-page-title">{resolvedTitle}</h1>
              {subtitle && (
                <div className="otv-muted otv-featured-page-subtitle">{subtitle}</div>
              )}
            </div>
            {headerRight}
          </div>
          {categoryTabs}
        </>
      ) : (
        <div className="otv-form-row" style={{ flexWrap: 'wrap' }}>
          <div className="otv-featured-home-header-left">
            <h2 className="otv-featured-home-heading">{resolvedTitle}</h2>
            {categoryTabs}
          </div>
          {headerRight}
        </div>
      )}

      <div className="otv-grid-4">
        {visibleFeaturedCases.map((item) => {
          const isOpening = openingCaseId === item.id;
          const cardTitle = locale === 'zh-CN' ? item.titleZh : item.titleEn;
          const cardSubtitle = locale === 'zh-CN' ? item.subtitleZh : item.subtitleEn;
          return (
            <Button
              key={item.id}
              type="button"
              variant="plain"
              className="otv-featured-card"
              disabled={Boolean(openingCaseId)}
              onClick={() => void handleOpenFeaturedCase(item)}
              data-testid={
                variant === 'page' && item.serverTemplateId
                  ? `remix-template-${item.serverTemplateId}`
                  : `featured-case-${item.id}`
              }
            >
              <div className="otv-featured-poster" style={{ background: item.posterGradient }}>
                {item.coverImage ? (
                  <>
                    <img
                      src={item.coverImage}
                      alt={cardTitle}
                      className="otv-featured-poster-img"
                      style={item.coverPosition ? { objectPosition: item.coverPosition } : undefined}
                      loading="lazy"
                    />
                    <div className="otv-featured-poster-scrim" aria-hidden="true" />
                  </>
                ) : (
                  <div
                    className="otv-featured-poster-glow"
                    style={{ background: `radial-gradient(circle at 78% 28%, ${item.posterAccent}55 0%, transparent 62%)` }}
                  />
                )}
                <div className="otv-featured-poster-top">
                  <span className="otv-featured-pill-dark">{item.aspectRatio}</span>
                  <span className="otv-featured-pill-dark">
                    {locale === 'zh-CN' ? item.badgeZh : item.badgeEn}
                  </span>
                </div>
                <div className="otv-featured-poster-center">
                  <span className="otv-featured-poster-kicker" style={{ color: item.posterAccent }}>
                    {locale === 'zh-CN' ? item.posterTagZh : item.posterTagEn}
                  </span>
                  <span className="otv-featured-poster-title">{cardTitle.split('·')[0].trim()}</span>
                </div>
                <div className="otv-featured-poster-cta">
                  {isOpening ? <Loader2 size={13} className="otv-spin" /> : <GitBranch size={13} />}
                  <span>
                    {isOpening
                      ? locale === 'zh-CN'
                        ? '创建中…'
                        : 'Opening…'
                      : locale === 'zh-CN'
                        ? '打开画布'
                        : 'Open Canvas'}
                  </span>
                </div>
              </div>

              <div className="otv-featured-meta">
                <div className="otv-featured-title">{cardTitle}</div>
                <div className="otv-featured-sub" title={cardSubtitle}>
                  <span>
                    {item.nodeCount} {locale === 'zh-CN' ? '节点' : 'nodes'}
                  </span>
                  <span>·</span>
                  <span>{item.estCost}</span>
                  <span>·</span>
                  <span className="otv-featured-sub-desc">{cardSubtitle}</span>
                </div>
              </div>
            </Button>
          );
        })}
      </div>
    </section>
  );
}
