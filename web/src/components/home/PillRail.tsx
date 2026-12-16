import { useEffect, useRef, useState, type ReactNode } from 'react';
import RiArrowLeftSLine from 'open-design-ui/icons/arrow-left-s-line';
import RiArrowRightSLine from 'open-design-ui/icons/arrow-right-s-line';
import { IconButton } from 'open-design-ui/icon-button';
import { useI18n } from '../../store/useI18n';

export function PillRail({ children, variant }: {
  children: ReactNode;
  variant: 'examples' | 'categories';
}) {
  const t = useI18n();
  const examples = variant === 'examples';
  const rail = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ overflow: false, left: false, right: false });

  useEffect(() => {
    const outer = rail.current;
    const el = track.current;
    const row = content.current;
    if (!outer || !el || !row) return;
    const update = () => {
      const overflow = row.scrollWidth > outer.clientWidth + 2;
      const left = overflow && el.scrollLeft > 2;
      const right = overflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setScroll((prev) => prev.overflow === overflow && prev.left === left && prev.right === right
        ? prev : { overflow, left, right });
    };
    const observer = new ResizeObserver(update);
    observer.observe(outer);
    observer.observe(el);
    observer.observe(row);
    const onWheel = (e: WheelEvent) => {
      const canMove = e.deltaY > 0
        ? el.scrollLeft + el.clientWidth < el.scrollWidth - 2
        : el.scrollLeft > 2;
      if (canMove && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollBy({ left: e.deltaY, behavior: 'instant' });
      }
    };
    el.addEventListener('scroll', update, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', update);
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  const arrow = (left: boolean) => {
    const Icon = left ? RiArrowLeftSLine : RiArrowRightSLine;
    const text = left ? t.home.scrollLeft : t.home.scrollRight;
    return (
      <IconButton
        variant="plain"
        type="button"
        className="otv-composer-rail-arrow"
        disabled={left ? !scroll.left : !scroll.right}
        onClick={() => track.current?.scrollBy({ left: left ? -240 : 240 })}
        title={text}
        aria-label={text}
        icon={<Icon size={14} aria-hidden="true" />}
        data-testid={examples ? `home-query-rail-${left ? 'left' : 'right'}` : undefined}
      />
    );
  };

  return (
    <div
      ref={rail}
      className="otv-composer-rail"
      role="group"
      aria-label={examples ? t.home.examples : t.community.categories}
    >
      {scroll.overflow && arrow(true)}
      <div
        ref={track}
        className="otv-composer-rail-track"
        data-fade-left={scroll.left || undefined}
        data-fade-right={scroll.right || undefined}
      >
        <div ref={content} className={examples ? 'otv-composer-rail-items' : 'otv-featured-tabs'}>
          {children}
        </div>
      </div>
      {scroll.overflow && arrow(false)}
    </div>
  );
}
