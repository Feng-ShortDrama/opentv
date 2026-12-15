import { productMediaUrl } from '../../api/transport';
import { useState } from 'react';
import type { ProjectMetadata } from '@shared/types';
import { api } from '../../api/client';
import { FEATURED_CANVAS_CASES } from '../../data/featuredCases';
import { useAppStore } from '../../store/useAppStore';

const defaultCovers = [
  '/stills/project-studio.webp',
  '/stills/project-film.webp',
  '/stills/project-storyboard.webp',
];

export function defaultCover(id: string) {
  // Keep the cover stable when projects are renamed, filtered or reordered.
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return defaultCovers[hash % defaultCovers.length];
}

export function CardCover({ src, fallback = defaultCovers[0] }: { src?: string; fallback?: string }) {
  const [failed, setFailed] = useState<string>();
  const showFallback = !src || failed === src;
  return (
    <img
      src={productMediaUrl(showFallback ? fallback : src)}
      alt=""
      loading="lazy"
      decoding="async"
      onError={showFallback || src === fallback ? undefined : () => setFailed(src)}
    />
  );
}

export function ProjectCover({ project }: { project: ProjectMetadata }) {
  const image = useAppStore((s) => s.projectAssets[project.id]?.find((asset) => asset.kind === 'image'));
  const asset = project.coverAssetPath || image;
  // Older templates included the genre after the title. Starter prompts quote the title.
  const title = project.name.split(' · ')[0].replaceAll('’', "'");
  const template = FEATURED_CANVAS_CASES.find((item) =>
    item.titleZh === title || item.titleEn === title || project.description?.includes(`《${item.titleZh}》`),
  );
  const src = asset ? api.getAssetFileUrl(project.id, asset) : template?.coverImage;
  const fallback = asset && template?.coverImage ? template.coverImage : defaultCover(project.id);
  return <CardCover src={src} fallback={fallback} />;
}
