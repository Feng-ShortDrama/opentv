import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import RiArrowLeftSLine from 'open-design-ui/icons/arrow-left-s-line';
import RiArrowRightSLine from 'open-design-ui/icons/arrow-right-s-line';
import { IconButton } from 'open-design-ui/icon-button';
import type { ProjectMetadata } from '@shared/types';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { ProjectCover, useProjectCovers } from './CardCover';

export function RecentProjects({ projects }: { projects: ProjectMetadata[] }) {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const covers = useProjectCovers(projects);
  const recent = useMemo(() => [...projects]
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
    .slice(0, 8), [projects]);
  const date = useMemo(() => new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }), [locale]);
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = track.current!;
    const update = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges(prev => prev.left === left && prev.right === right ? prev : { left, right });
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (!observer) update();
    observer?.observe(el);
    observer?.observe(el.firstElementChild!);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      observer?.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [recent]);

  function scroll(direction: number) {
    const el = track.current!;
    const [first, second] = el.children;
    if (second) {
      const step = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
      const index = direction > 0 ? Math.floor((el.scrollLeft + 1) / step) + 1 : Math.ceil((el.scrollLeft - 1) / step) - 1;
      el.scrollTo({ left: index * step });
    }
  }

  return (
    <div className="otv-recent-projects" role="group" aria-label={t.home.recentProjects}>
      <div className="otv-recent-track" ref={track} data-fade-right={edges.right || undefined}>
        {recent.map((project) => {
          const updated = Date.parse(project.updatedAt);
          const timestamp = Number.isFinite(updated) ? date.format(updated) : '';
          return (
            <Link
              key={project.id}
              className="otv-recent-project"
              to={buildWorkspacePath(project.id, 'canvas', project.activeCanvasId ?? project.canvases?.[0]?.id)}
              title={project.name}
              aria-label={`${t.app.open} ${project.name} ${timestamp}`}
            >
              <ProjectCover sources={covers.get(project.id)!} />
              <span className="otv-recent-copy">
                <strong className="otv-truncate">{project.name}</strong>
                {timestamp && <time dateTime={project.updatedAt}>{timestamp}</time>}
              </span>
            </Link>
          );
        })}
      </div>
      {edges.left && (
        <IconButton type="button" variant="plain" className="otv-recent-arrow is-left"
          aria-label={t.home.scrollLeft} icon={<RiArrowLeftSLine size={16} />} onClick={() => scroll(-1)} />
      )}
      {edges.right && (
        <IconButton type="button" variant="plain" className="otv-recent-arrow is-right"
          aria-label={t.home.scrollRight} icon={<RiArrowRightSLine size={16} />} onClick={() => scroll(1)} />
      )}
    </div>
  );
}
