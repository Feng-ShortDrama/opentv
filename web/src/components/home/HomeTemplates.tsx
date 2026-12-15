import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Play, X } from 'lucide-react';
import { Button, buttonClasses, buttonSizes } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { useNavigate } from 'react-router';
import { FEATURED_CANVAS_CASES, type FeaturedCanvasCase, type FeaturedCategory } from '../../data/featuredCases';
import { useAppStore, useI18n } from '../../store/useAppStore';

interface HomeTemplatesProps {
  busy: boolean;
  openingCaseId: string | null;
  onUse: (item: FeaturedCanvasCase) => void;
}

const categories = [
  { id: 'recommended', zh: '推荐', en: 'Recommended' },
  { id: 'short-drama', zh: '竖屏短剧', en: 'Short Drama' },
  { id: 'comic-drama', zh: '国风漫剧', en: 'Motion Comic' },
  { id: 'workflow', zh: '进阶工作流', en: 'Workflows' },
] as const;

function SamplePlayer({ video, poster }: NonNullable<FeaturedCanvasCase['sample']>) {
  const zh = useAppStore(s => s.locale === 'zh-CN');
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // The local static server returns whole files with no range support. Give
    // the player a seekable MP4 only while this preview is open.
    const controller = new AbortController();
    let url: string | undefined;
    async function load() {
      try {
        const response = await fetch(video, { signal: controller.signal });
        if (!response.ok) throw new Error(response.statusText);
        const file = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(file.slice(0, file.size, 'video/mp4'));
        setSrc(url);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [video]);

  if (failed) return <p role="alert">{zh ? '样片暂时无法播放，仍可使用模板。' : 'Preview unavailable. You can still use this template.'}</p>;
  return <video src={src} poster={poster} autoPlay controls playsInline onError={() => setFailed(true)} />;
}

export function HomeTemplates({ busy, openingCaseId, onUse }: HomeTemplatesProps) {
  const t = useI18n();
  const zh = useAppStore(s => s.locale === 'zh-CN');
  const navigate = useNavigate();
  const [category, setCategory] = useState<FeaturedCategory>('recommended');
  const [preview, setPreview] = useState<FeaturedCanvasCase | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const items = category === 'recommended'
    ? FEATURED_CANVAS_CASES
    : FEATURED_CANVAS_CASES.filter(item => item.category === category);

  return (
    <section className="otv-home-templates" data-testid="home-featured-wall">
      <div className="otv-featured-header">
        <h2>{t.home.featuredTemplates}</h2>
        <Button type="button" variant="ghost" size="md" onClick={() => void navigate('/featured')}>
          {zh ? '全部模板' : 'All templates'} <ArrowRight size={13} aria-hidden="true" />
        </Button>
      </div>
      <div className="otv-featured-tabs">
        {categories.map(tab => (
          <Button key={tab.id} type="button" variant="plain"
            className={`otv-featured-tab ${category === tab.id ? 'active' : ''}`}
            aria-pressed={category === tab.id} onClick={() => setCategory(tab.id)}>
            {zh ? tab.zh : tab.en}
          </Button>
        ))}
      </div>
      <div className="otv-featured-grid" data-category={category}>
        {items.map(item => {
          const title = zh ? item.titleZh : item.titleEn;
          const subtitle = zh ? item.subtitleZh : item.subtitleEn;
          const sample = item.sample;
          return (
            <article key={item.id} className="otv-featured-card" data-has-sample={!!sample}>
              <div className="otv-featured-cover" style={{ background: item.posterGradient }}>
                {sample ? (
                  <Button type="button" variant="plain" className="otv-featured-poster"
                    data-testid={`home-poster-${item.id}`}
                    aria-label={`${t.home.previewSample} ${title}`}
                    onClick={() => {
                      setPreview(item);
                      dialog.current?.showModal();
                    }}>
                    <img src={sample.poster} alt="" />
                    <span className="otv-featured-play" aria-hidden="true">
                      <Play size={18} fill="currentColor" />
                    </span>
                  </Button>
                ) : (
                  <span className="otv-featured-poster-title">
                    <span style={{ color: item.posterAccent }}>{zh ? item.posterTagZh : item.posterTagEn}</span>
                    {title.split('·')[0].trim()}
                  </span>
                )}
                <Button type="button" variant="plain" className="otv-featured-use"
                  data-testid={`featured-case-${item.id}`}
                  aria-label={`${t.home.useTemplate} ${title}`}
                  disabled={busy} loading={openingCaseId === item.id}
                  onClick={() => onUse(item)}>
                  <span className={buttonClasses('primary', buttonSizes.lg)}>{t.home.useTemplate}</span>
                </Button>
              </div>
              <div className="otv-featured-copy">
                <h3 title={title}>{title}</h3>
                <span title={subtitle}>{item.nodeCount} {zh ? '节点' : 'nodes'} · {item.estCost} · {subtitle}</span>
              </div>
            </article>
          );
        })}
      </div>
      <dialog ref={dialog} className="otv-sample-dialog" aria-labelledby="sample-title"
        onClose={() => setPreview(null)}
        onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
        {preview?.sample && (
          <div>
            <div className="otv-modal-header">
              <h2 className="otv-modal-title" id="sample-title">{zh ? preview.titleZh : preview.titleEn}</h2>
              <IconButton type="button" variant="ghost" size="md" aria-label={t.app.close}
                icon={<X size={16} />} onClick={() => dialog.current?.close()} />
            </div>
            <SamplePlayer key={preview.id} {...preview.sample} />
            <div className="otv-modal-footer">
              <span className="otv-muted">{zh ? '使用模板会创建可编辑的画布，不会自动生成视频。' : 'Opens an editable canvas without generating video.'}</span>
              <Button type="button" variant="primary" size="lg" disabled={busy} data-testid="use-preview-template"
                onClick={() => {
                  dialog.current?.close();
                  onUse(preview);
                }}>
                {t.home.useTemplate}
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
