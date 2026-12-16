import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import RiArrowRightLine from 'open-design-ui/icons/arrow-right-line';
import RiCheckLine from 'open-design-ui/icons/check-line';
import RiCloseLine from 'open-design-ui/icons/close-line';
import RiExternalLinkLine from 'open-design-ui/icons/external-link-line';
import RiFileCopyLine from 'open-design-ui/icons/file-copy-line';
import RiShareLine from 'open-design-ui/icons/share-line';
import RiSparkling2Line from 'open-design-ui/icons/sparkling-2-line';
import { Button, buttonClasses, buttonSizes } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { useHref } from 'react-router';
import type { CanvasNode, TemplateBeat } from '@shared/types';
import { streamPreviews } from '@/data/examplePreviews';
import { productMediaUrl } from '../../api/transport';
import type { FeaturedCanvasCase, FeaturedCategory } from '../../data/featuredCases';
import { useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';
import { normalizeTrackingTemplateId } from '@shared/tracking-config';
import { trackUiClick } from '../../tracking/tracert';
import { useElementViewed } from '../../tracking/useElementViewed';
import {
  formatModelLabel,
  normalizeCreationPrompt,
  resolveTemplateMode,
  shouldShowWorkflowNodes,
  type ResolvedTemplateMode,
} from './templateHelpers';
import { LazyStyle } from '@/components/common/LazyStyle';
import templateDetailModalCss from './template-detail-modal.css?inline';

export { formatModelLabel, resolveTemplateMode, type ResolvedTemplateMode };

export interface TemplateCategoryMeta {
  id: FeaturedCategory;
  zh: string;
  en: string;
}

export function buildTemplateRemixPrompt(item: FeaturedCanvasCase, zh: boolean): string {
  const normalizedPrompt = normalizeCreationPrompt(item.creationPrompt);
  if (normalizedPrompt) return normalizedPrompt;

  const graphNodes = item.nodes?.length ? item.nodes : (item.buildGraph?.().nodes ?? []);
  const nodePrompts = graphNodes
    .map((node) => {
      const data = node.data as { label?: string; prompt?: string; dialogueText?: string } | undefined;
      const text = (data?.prompt || data?.dialogueText || '').trim();
      if (!text) return '';
      return data?.label ? `[${data.label}] ${text}` : text;
    })
    .filter(Boolean)
    .slice(0, 4);
  if (nodePrompts.length > 0) {
    return nodePrompts.join('\n\n');
  }

  const title = zh ? item.titleZh : item.titleEn;
  const subtitle = zh ? item.subtitleZh : item.subtitleEn;
  const modelsText = item.models?.length ? ` (${item.models.slice(0, 4).join(', ')})` : '';
  const durationText = item.durationLabel ? (zh ? `，目标时长约 ${item.durationLabel}` : `, target duration ~${item.durationLabel}`) : '';

  if (zh) {
    return `参考「${title}」的节奏与镜头语言，帮我策划一条 ${item.aspectRatio} 的原创复刻作品${durationText}。\n核心参考：${subtitle}${modelsText ? `\n推荐参考模型：${item.models?.slice(0, 4).join(' / ')}` : ''}\n请先拆解 4 幕核心分镜（含黄金 3 秒钩子、冲突升级、反转高潮、结尾留钩），并给出可直接替换的主角人设、关键帧提示词与台词配音建议。`;
  }
  return `Create an original ${item.aspectRatio} remix inspired by "${title}"${durationText}.\nReference summary: ${subtitle}${modelsText}\nBreak down a 4-beat shot list (3-second hook, escalating conflict, twist payoff, ending hook) with swappable character descriptions, keyframe prompts, and dialogue cues.`;
}

function formatNodeTypeTag(type: string, zh: boolean): string {
  const key = type.toLowerCase();
  const map: Record<string, [string, string]> = {
    text: ['TEXT', 'TEXT'],
    director: ['DIRECTOR', 'DIRECTOR'],
    image: ['IMAGE', 'IMAGE'],
    video: ['VIDEO', 'VIDEO'],
    audio: ['AUDIO', 'AUDIO'],
    editor: ['EDITOR', 'EDITOR'],
    lipsync: ['LIPSYNC', 'LIPSYNC'],
    stage3d: ['3D STAGE', '3D STAGE'],
  };
  const found = map[key];
  return found ? (zh ? found[0] : found[1]) : key.toUpperCase().slice(0, 12);
}

function formatAspectLabel(aspectRatio: string, zh: boolean): string {
  if (!zh) return aspectRatio;
  if (aspectRatio === '9:16') return '9:16 竖屏';
  if (aspectRatio === '16:9') return '16:9 横屏';
  if (aspectRatio === '1:1') return '1:1 方形';
  if (aspectRatio === '3:4') return '3:4 竖版';
  if (aspectRatio === '4:3') return '4:3 横版';
  return aspectRatio;
}

function defaultBeatsForCategory(
  category: Exclude<FeaturedCategory, 'recommended'>,
  zh: boolean,
): TemplateBeat[] {
  if (!zh) {
    return [
      { time: '00:00', title: '3-Second Hook', description: 'Open directly on the highest-tension frame or provocative line to stop the scroll.' },
      { time: '00:05', title: 'Setup & Conflict', description: 'Establish character stakes, contrast, or core product problem in 1–2 crisp shots.' },
      { time: '00:12', title: 'Twist / Payoff', description: 'Deliver the identity reveal, emotional turn, or visual transformation hero shot.' },
      { time: '00:20', title: 'Cliffhanger / CTA', description: 'Hold on an expressive close-up with a next-episode hook or action prompt.' },
    ];
  }
  switch (category) {
    case 'comic-drama':
      return [
        { time: '00:00', title: '高燃开篇画格', description: '强构图全景或特写直出世界观压迫感，首句独白/音效立刻抓人。' },
        { time: '00:06', title: '人物登场立设', description: '固定主角画风与服饰特征，用 2 个对切画格交代立场与敌我冲突。' },
        { time: '00:14', title: '技能 / 反转爆发', description: '动态漫效叠加粒子与运镜推拉，引爆本段情绪与视觉峰值。' },
        { time: '00:22', title: '留白与下集钩子', description: '定格主角眼神特写或悬念字幕，顺滑衔接下一话连载。' },
      ];
    case 'pet-ip':
      return [
        { time: '00:00', title: '萌宠反差定格', description: '固定 IP 主角正脸特写，用拟人化动作或夸张表情瞬间建立记忆点。' },
        { time: '00:05', title: '日常小风波', description: '抛出生活化小任务或突发状况，保持统一场景光线与毛发一致性。' },
        { time: '00:11', title: '神反转 / 暖心互动', description: '用俏皮配音或字幕放大情绪笑点，完成单集核心包袱。' },
        { time: '00:18', title: '招牌收尾', description: '复用固定片尾动作或口头禅，强化系列日更账号的识别度。' },
      ];
    case 'game-ad':
      return [
        { time: '00:00', title: '吸睛失败 / 选择钩子', description: '前 3 秒抛出紧迫危机或直观二选一难题，激发玩家“我上我也行”的冲动。' },
        { time: '00:05', title: '爽感升级演示', description: '快速切换角色成长、数值暴涨或连招清屏画面，节奏紧凑不拖沓。' },
        { time: '00:12', title: '高阶 Boss / 反转', description: '呈现核心玩法卖点或稀有奖励掉落，强化转化期待。' },
        { time: '00:18', title: '强引导落地页', description: '定格游戏标题与福利卖点，配合口播引导点击试玩。' },
      ];
    case 'commercial':
      return [
        { time: '00:00', title: '痛点 / 奇观开场', description: '用高质感微距镜头或反常识剧情切入，3 秒锁定目标人群注意力。' },
        { time: '00:05', title: '主角产品亮相', description: '主视觉居中呈现核心外观与质感，突出 1 个最易懂的差异化卖点。' },
        { time: '00:11', title: '场景对比实证', description: '放入真实使用前后的情绪与效果对比，增强信任与种草欲。' },
        { time: '00:18', title: '品牌定版与口令', description: '干净收尾展示卖点标签与行动指引，方便批量替换不同 SKU。' },
      ];
    case 'mv':
      return [
        { time: '00:00', title: '氛围建立前奏', description: '大景深空镜搭配光影呼吸感，跟随音乐前奏铺开情绪基调。' },
        { time: '00:08', title: '主体入画踩点', description: '核心人物或意象在鼓点切入，镜头匀速推进强化沉浸感。' },
        { time: '00:16', title: '副歌蒙太奇爆发', description: '高密度跨场景转场与视觉奇观呼应高潮旋律，拉满大片感。' },
        { time: '00:26', title: '余韵淡出', description: '节奏放缓回到标志性构图，留出情绪回味空间。' },
      ];
    case 'workflow':
      return [
        { time: '01', title: '输入脚本 / 素材', description: '填写主题梗概、台词文本或上传参考底图，定义输出画幅与风格。' },
        { time: '02', title: '多路并行生成', description: '并行调用图像或视频模型生成候选镜头，支持同镜双模型对比。' },
        { time: '03', title: '音画同步增强', description: '补充配音、口型同步或字幕轨道，校验节拍与情绪连贯性。' },
        { time: '04', title: '合成导出成片', description: '汇总全部确认片段进入剪辑拼接节点，一键导出最终成片。' },
      ];
    case 'short-drama':
    default:
      return [
        { time: '00:00', title: '黄金 3 秒冲突钩子', description: '直接切入压迫感最强的误解或危机瞬间，第一句台词即抛出核心矛盾。' },
        { time: '00:06', title: '情绪铺垫与施压', description: '反派或环境持续加码，用近景微表情反打放大主角的隐忍与处境。' },
        { time: '00:14', title: '身份揭晓 / 反转打脸', description: '关键信物或人物入场引爆局势翻转，切换节奏更快的特写连切。' },
        { time: '00:22', title: '强钩子定格收尾', description: '留下一句悬念金句或新危机线索，自然衔接下一集连播。' },
      ];
  }
}

export function TemplateCoverImage({
  src,
  alt = '',
  objectPosition,
  loading = 'lazy',
  fallback = null,
}: {
  src: string;
  alt?: string;
  objectPosition?: string;
  loading?: 'lazy' | 'eager';
  fallback?: ReactNode;
}) {
  const resolvedSrc = productMediaUrl(src);
  const imgRef = useRef<HTMLImageElement>(null);
  const [portraitSrc, setPortraitSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const portrait = portraitSrc === resolvedSrc;
  const failed = failedSrc === resolvedSrc;

  useEffect(() => {
    const el = imgRef.current;
    if (el?.complete && el.naturalWidth > 0 && el.naturalHeight > el.naturalWidth * 1.08) {
      setPortraitSrc(resolvedSrc);
    }
  }, [resolvedSrc]);

  if (failed) {
    return <>{fallback}</>;
  }

  return (
    <>
      {portrait && (
        <img src={resolvedSrc} alt="" aria-hidden="true" className="otv-cover-blur" loading={loading} />
      )}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        className={portrait ? 'otv-cover-portrait' : undefined}
        style={portrait ? undefined : { objectPosition }}
        loading={loading}
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth > 0 && el.naturalHeight > el.naturalWidth * 1.08) {
            setPortraitSrc(resolvedSrc);
          }
        }}
        onError={() => setFailedSrc(resolvedSrc)}
      />
    </>
  );
}

interface DetailVideoPlayerProps {
  video: string;
  poster?: string;
  showBackdrop: boolean;
  sourceUrl?: string;
  title: string;
  zh: boolean;
  onMediaDimensions: (width: number, height: number) => void;
  onError?: () => void;
}

function isCrossOriginMediaUrl(video: string): boolean {
  if (!video || video.startsWith('/') || video.startsWith('data:')) return false;
  if (video.startsWith('blob:')) return true;
  try {
    const parsed = new URL(video, window.location.href);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return parsed.origin !== window.location.origin;
  } catch {
    // fail-open: unparseable URL falls back to same-origin blob loader
    return false;
  }
}

function DetailVideoPlayer({
  video,
  poster,
  showBackdrop,
  sourceUrl,
  title,
  zh,
  onMediaDimensions,
  onError,
}: DetailVideoPlayerProps) {
  const shouldStream = streamPreviews || isCrossOriginMediaUrl(video);
  const [src, setSrc] = useState<string | undefined>(shouldStream ? video : undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (shouldStream) {
      setSrc(video);
      return;
    }
    setSrc(undefined);
    // Same-origin bundled static files may return whole 200 responses without
    // range support; load into an object URL while open so seeking stays smooth.
    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function load() {
      try {
        const response = await fetch(video, { signal: controller.signal });
        if (!response.ok) throw new Error(response.statusText);
        const file = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(file.slice(0, file.size, 'video/mp4'));
        setSrc(objectUrl);
      } catch {
        if (!controller.signal.aborted) {
          setFailed(true);
          onError?.();
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [shouldStream, video]);

  if (failed) {
    return (
      <div className="otv-tpl-media-error">
        {poster && <img src={poster} alt="" className="otv-tpl-media-cover" />}
        <div className="otv-tpl-media-error-scrim" role="alert">
          <p>{zh ? '样片暂时无法播放，仍可直接使用模板。' : 'Preview unavailable. You can still use this template.'}</p>
          {sourceUrl && (
            <a
              className={buttonClasses('secondary', buttonSizes.sm)}
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <RiExternalLinkLine size={13} aria-hidden="true" />
              {zh ? '打开原视频页' : 'Open source'}
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {showBackdrop && poster && <img src={poster} alt="" aria-hidden="true" className="otv-tpl-media-blur" />}
      <video
        className="otv-tpl-video"
        src={shouldStream ? video : src}
        poster={poster}
        aria-label={title}
        autoPlay
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (el.videoWidth > 0 && el.videoHeight > 0) {
            onMediaDimensions(el.videoWidth, el.videoHeight);
          }
        }}
        onError={() => {
          setFailed(true);
          onError?.();
        }}
      />
    </>
  );
}

interface TemplateDetailModalProps {
  item: FeaturedCanvasCase | null;
  categories: readonly TemplateCategoryMeta[];
  allItems: FeaturedCanvasCase[];
  busy: boolean;
  openingCaseId: string | null;
  onClose: () => void;
  onSelect: (next: FeaturedCanvasCase) => void;
  onSelectCategory: (cat: Exclude<FeaturedCategory, 'recommended'>) => void;
  onRemix: (item: FeaturedCanvasCase) => void;
  onOpenCanvas: (item: FeaturedCanvasCase) => void;
}

export function TemplateDetailModal({
  item,
  categories,
  allItems,
  busy,
  openingCaseId,
  onClose,
  onSelect,
  onSelectCategory,
  onRemix,
  onOpenCanvas,
}: TemplateDetailModalProps) {
  const t = useI18n();
  const featuredHref = useHref('/featured');
  const zh = useAppStore((s) => s.locale === 'zh-CN');
  const pushToast = useAppStore((s) => s.pushToast);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const coverImgRef = useRef<HTMLImageElement>(null);
  const promptTimerRef = useRef<number | undefined>(undefined);
  const shareTimerRef = useRef<number | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<'primary' | 'prompt'>('primary');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [mediaDims, setMediaDims] = useState<{ id: string; w: number; h: number } | null>(null);
  const [failedCoverSrc, setFailedCoverSrc] = useState<string | null>(null);
  const [failedVideoKey, setFailedVideoKey] = useState<string | null>(null);
  const closingViaActionRef = useRef(false);
  const trackedTemplateId = item ? normalizeTrackingTemplateId(item.serverTemplateId ?? item.id, true) : undefined;
  useElementViewed(
    Boolean(item),
    item ? `template_detail:${item.id}` : null,
    'template_detail',
    'modal',
    trackedTemplateId ? { template_id: trackedTemplateId } : undefined,
  );
  const handleDismiss = () => {
    if (!closingViaActionRef.current && item) {
      trackUiClick('template_detail', 'dismiss', {
        ...(trackedTemplateId ? { template_id: trackedTemplateId } : {}),
      });
    }
    closingViaActionRef.current = false;
    onClose();
  };

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (item && !el.open) {
      el.showModal();
    } else if (!item && el.open) {
      el.close();
    }
  }, [item]);

  useEffect(() => {
    return () => {
      window.clearTimeout(promptTimerRef.current);
      window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setActiveTab('primary');
    window.clearTimeout(promptTimerRef.current);
    window.clearTimeout(shareTimerRef.current);
    setCopiedPrompt(false);
    setCopiedShare(false);
    setMediaDims(null);
    setFailedCoverSrc(null);
    setFailedVideoKey(null);
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [item?.id]);

  useEffect(() => {
    const el = coverImgRef.current;
    if (item && el?.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
      setMediaDims({ id: item.id, w: el.naturalWidth, h: el.naturalHeight });
    }
  }, [item]);

  const mode: ResolvedTemplateMode = item ? resolveTemplateMode(item) : 'agent-remix';
  const hasWorkflow = mode === 'canvas' || mode === 'reference';
  const canOpenCanvas = mode === 'canvas';

  const previewNodes = useMemo<CanvasNode[]>(() => {
    if (!item) return [];
    if (item.nodes && item.nodes.length > 0) return item.nodes.slice(0, 10);
    if (item.buildGraph) return item.buildGraph().nodes.slice(0, 10);
    return [];
  }, [item]);

  const resolvedModels = useMemo<string[]>(() => {
    if (!item) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    const add = (raw: string | undefined) => {
      if (!raw) return;
      const label = formatModelLabel(raw);
      if (!label || seen.has(label.toLowerCase())) return;
      seen.add(label.toLowerCase());
      out.push(label);
    };
    for (const m of item.models ?? []) add(m);
    for (const n of previewNodes) {
      const model = (n.data as { model?: string } | undefined)?.model;
      add(model);
    }
    return out.slice(0, 8);
  }, [item, previewNodes]);

  const resolvedPrompt = useMemo(
    () => (item ? buildTemplateRemixPrompt(item, zh) : ''),
    [item, zh],
  );

  const resolvedBeats = useMemo<TemplateBeat[]>(() => {
    if (!item) return [];
    if (item.beats && item.beats.length > 0) return item.beats;
    return defaultBeatsForCategory(item.category, zh);
  }, [item, zh]);

  const relatedItems = useMemo<FeaturedCanvasCase[]>(() => {
    if (!item) return [];
    const sameCat = allItems.filter((c) => c.id !== item.id && c.category === item.category);
    if (sameCat.length >= 4) return sameCat.slice(0, 4);
    const others = allItems.filter((c) => c.id !== item.id && c.category !== item.category);
    return [...sameCat, ...others].slice(0, 4);
  }, [allItems, item]);

  const categoryMeta = item ? categories.find((c) => c.id === item.category) : undefined;
  const categoryLabel = categoryMeta ? (zh ? categoryMeta.zh : categoryMeta.en) : '';
  const title = item ? (zh ? item.titleZh : item.titleEn) : '';
  const subtitle = item ? (zh ? item.subtitleZh : item.subtitleEn) : '';
  const resolvedCover = item?.coverImage ? productMediaUrl(item.coverImage) : undefined;
  const rawPoster = item?.sample?.poster || item?.coverImage;
  const poster = rawPoster ? productMediaUrl(rawPoster) : undefined;
  const activeDims = item && mediaDims?.id === item.id ? mediaDims : null;
  const declaredPortraitVideo = Boolean(
    item?.sample?.video && (item.aspectRatio === '9:16' || item.aspectRatio === '3:4'),
  );
  const isPortraitStage = activeDims
    ? activeDims.h > activeDims.w * 1.05
    : declaredPortraitVideo;
  const isNarrowMedia = activeDims
    ? activeDims.w / activeDims.h < 1.5
    : Boolean(item?.sample?.video && (item.aspectRatio === '9:16' || item.aspectRatio === '3:4' || item.aspectRatio === '1:1' || item.aspectRatio === '4:3'));

  const modeLabel =
    mode === 'canvas'
      ? (zh ? '含完整画布' : 'Full Canvas')
      : mode === 'reference'
        ? (zh ? '含画布参考' : 'Canvas Blueprint')
        : (zh ? 'AI 0-1 复刻' : 'AI Remix');

  const handleCopyPrompt = async () => {
    if (!resolvedPrompt) return;
    try {
      await navigator.clipboard.writeText(resolvedPrompt);
      setCopiedPrompt(true);
      pushToast(zh ? '已复制参考提示词' : 'Prompt copied', 'success');
      window.clearTimeout(promptTimerRef.current);
      promptTimerRef.current = window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      pushToast(zh ? '复制失败，请手动选中复制' : 'Failed to copy prompt', 'error');
    }
  };

  const handleShare = async () => {
    if (!item) return;
    try {
      const shareUrl = new URL(featuredHref, window.location.origin);
      shareUrl.searchParams.set('template', item.id);
      await navigator.clipboard.writeText(shareUrl.href);
      setCopiedShare(true);
      pushToast(zh ? '已复制模板链接' : 'Template link copied', 'success');
      window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setCopiedShare(false), 1800);
    } catch {
      pushToast(zh ? '复制链接失败' : 'Failed to copy link', 'error');
    }
  };

  const replaceableSlots = zh
    ? [
        { label: '剧情梗概与台词', hint: '可改写' },
        { label: '主角参考图', hint: '支持上传' },
        { label: '画风与配音声线', hint: '可切换' },
      ]
    : [
        { label: 'Story & Dialogue', hint: 'Editable' },
        { label: 'Character Reference', hint: 'Upload' },
        { label: 'Visual Style & Voice', hint: 'Swappable' },
      ];

  const isMultiEpisode = Boolean(
    item?.episodesLabel &&
    !/^(单集|第[一1][集话章])$/.test(item.episodesLabel.trim()) &&
    /连载|合集|全集|季|\d+\s*[-–~]\s*\d+\s*[集话章]|共\s*\d+\s*[集话章]|EP0?1\s*[-–/]/i.test(item.episodesLabel),
  );
  const metric4Label = item?.durationLabel
    ? (zh ? '参考时长' : 'Duration')
    : item?.episodesLabel
      ? (zh ? '集数说明' : 'Episodes')
      : (zh ? '参考时长' : 'Duration');
  const metric4Value = item?.durationLabel || item?.episodesLabel || (zh ? '约 15 秒' : '~15s');
  const showWorkflowNodes = shouldShowWorkflowNodes(previewNodes.length);

  return (
    <dialog
      ref={dialogRef}
      className="otv-tpl-dialog"
      aria-labelledby="otv-tpl-dialog-title"
      data-testid="template-detail-dialog"
      onClose={handleDismiss}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <LazyStyle id="otv-template-detail-modal" css={templateDetailModalCss} />
      {item && (
        <>
          <header className="otv-tpl-dialog-header">
            <div className="otv-tpl-breadcrumb">
              <span>{t.home.featuredTemplates}</span>
              <span className="otv-tpl-breadcrumb-sep" aria-hidden="true">/</span>
              {categoryLabel && (
                <>
                  <Button
                    type="button"
                    variant="plain"
                    className="otv-tpl-breadcrumb-link"
                    onClick={() => {
                      onSelectCategory(item.category);
                      onClose();
                    }}
                  >
                    {categoryLabel}
                  </Button>
                  <span className="otv-tpl-breadcrumb-sep" aria-hidden="true">/</span>
                </>
              )}
              <span className="otv-tpl-breadcrumb-current" title={title}>{title}</span>
            </div>
            <IconButton
              type="button"
              variant="ghost"
              size="md"
              aria-label={t.app.close}
              icon={<RiCloseLine size={16} />}
              onClick={handleDismiss}
            />
          </header>

          <div ref={bodyRef} className="otv-tpl-dialog-body">
            <div className="otv-tpl-layout">
              <div className="otv-tpl-main">
                <div
                  className="otv-tpl-media-stage"
                  data-portrait={isPortraitStage ? 'true' : 'false'}
                  style={{ background: item.posterGradient }}
                >
                  {item.sample?.video ? (
                    <DetailVideoPlayer
                      key={item.id}
                      video={item.sample.video}
                      poster={poster}
                      showBackdrop={isNarrowMedia}
                      sourceUrl={item.sourceUrl}
                      title={title}
                      zh={zh}
                      onMediaDimensions={(w, h) => setMediaDims({ id: item.id, w, h })}
                      onError={() => setFailedVideoKey(`${item.id}:${item.sample?.video ?? ''}`)}
                    />
                  ) : resolvedCover && failedCoverSrc !== resolvedCover ? (
                    <>
                      {isNarrowMedia && (
                        <img src={resolvedCover} alt="" aria-hidden="true" className="otv-tpl-media-blur" />
                      )}
                      <img
                        ref={coverImgRef}
                        src={resolvedCover}
                        alt={title}
                        className={isNarrowMedia ? 'otv-tpl-media-cover otv-tpl-media-cover-contain' : 'otv-tpl-media-cover'}
                        style={isNarrowMedia ? undefined : { objectPosition: item.coverPosition }}
                        onLoad={(e) => {
                          const img = e.currentTarget;
                          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                            setMediaDims({ id: item.id, w: img.naturalWidth, h: img.naturalHeight });
                          }
                        }}
                        onError={() => setFailedCoverSrc(resolvedCover)}
                      />
                    </>
                  ) : (
                    <span className="otv-tpl-media-fallback">{title}</span>
                  )}

                  {((item.sample?.video && failedVideoKey !== `${item.id}:${item.sample.video}`) || item.episodesLabel) && (
                    <span className="otv-tpl-media-tag">
                      {item.sample?.video && failedVideoKey !== `${item.id}:${item.sample.video}`
                        ? (zh ? '成片样片预览 · 可播' : 'Playable Preview')
                        : item.episodesLabel}
                    </span>
                  )}
                </div>

                <div className="otv-tpl-tabs-block">
                  <div className="otv-tpl-tabs" role="tablist" aria-label={zh ? '模板详情切换' : 'Template details'}>
                    <Button
                      type="button"
                      variant="plain"
                      role="tab"
                      aria-selected={activeTab === 'primary'}
                      className={`otv-tpl-tab ${activeTab === 'primary' ? 'active' : ''}`}
                      onClick={() => setActiveTab('primary')}
                    >
                      {showWorkflowNodes
                        ? (zh ? `工作流节点 (${item.nodeCount})` : `Workflow Nodes (${item.nodeCount})`)
                        : (zh ? '镜头骨架' : 'Shot Beats')}
                    </Button>
                    <Button
                      type="button"
                      variant="plain"
                      role="tab"
                      aria-selected={activeTab === 'prompt'}
                      className={`otv-tpl-tab ${activeTab === 'prompt' ? 'active' : ''}`}
                      onClick={() => setActiveTab('prompt')}
                    >
                      {zh ? '参考提示词' : 'Reference Prompt'}
                    </Button>
                  </div>

                  <div className="otv-tpl-tab-panel" role="tabpanel">
                    {activeTab === 'primary' ? (
                      showWorkflowNodes ? (
                        <div className="otv-tpl-workflow-wrap">
                          <div className="otv-tpl-node-grid">
                            {previewNodes.map((node, idx) => {
                              const data = node.data as { label?: string; nodeType?: string; model?: string } | undefined;
                              const typeTag = formatNodeTypeTag(data?.nodeType || node.type || 'node', zh);
                              const nodeLabel = data?.label || `${typeTag} ${idx + 1}`;
                              const nodeModel = data?.model ? formatModelLabel(data.model) : undefined;
                              return (
                                <div key={node.id || idx} className="otv-tpl-node-card">
                                  <span className="otv-tpl-node-type">{typeTag}</span>
                                  <strong className="otv-tpl-node-label" title={nodeLabel}>{nodeLabel}</strong>
                                  {nodeModel && (
                                    <span className="otv-tpl-node-model" title={nodeModel}>{nodeModel}</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <p className="otv-tpl-workflow-note">
                            {zh
                              ? `包含 ${item.nodeCount} 个可编辑工作流节点${item.hasBundle ? '（完整工程包）' : ''}，打开画布后可逐节点替换提示词、参考图与模型，不会自动扣费生成。`
                              : `Includes ${item.nodeCount} editable workflow nodes. Opening creates a copy in your workspace without auto-generating.`}
                          </p>
                        </div>
                      ) : (
                        <div className="otv-tpl-workflow-wrap">
                          <div className="otv-tpl-beats-grid">
                            {resolvedBeats.map((beat, idx) => (
                              <div key={`${beat.title}-${idx}`} className="otv-tpl-beat-card">
                                <div className="otv-tpl-beat-head">
                                  <span className="otv-tpl-beat-index">{String(idx + 1).padStart(2, '0')}</span>
                                  {beat.time && <span className="otv-tpl-beat-time">{beat.time}</span>}
                                </div>
                                <strong className="otv-tpl-beat-title">{beat.title}</strong>
                                <p className="otv-tpl-beat-desc">{beat.description}</p>
                              </div>
                            ))}
                          </div>
                          {mode === 'reference' && item.nodeCount > 0 && (
                            <p className="otv-tpl-workflow-note">
                              {zh
                                ? `参考画布原含 ${item.nodeCount} 个节点，点击「一键做同款」将创建项目并把参考提示词写入 AI 导演台。`
                                : `Reference blueprint spans ${item.nodeCount} nodes. Remix creates a project with the reference prompt loaded into the AI Director node.`}
                            </p>
                          )}
                        </div>
                      )
                    ) : (
                      <div className="otv-tpl-prompt-box">
                        <pre className="otv-tpl-prompt-text">{resolvedPrompt}</pre>
                        <div className="otv-tpl-prompt-actions">
                          <Button type="button" variant="secondary" size="sm" onClick={() => void handleCopyPrompt()}>
                            {copiedPrompt ? <RiCheckLine size={13} aria-hidden="true" /> : <RiFileCopyLine size={13} aria-hidden="true" />}
                            {copiedPrompt ? (zh ? '已复制' : 'Copied') : (zh ? '复制提示词' : 'Copy prompt')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <aside className="otv-tpl-inspector">
                <div className="otv-tpl-pills">
                  <span className="otv-tpl-pill otv-tpl-pill-mode" data-mode={mode}>
                    <span className="otv-tpl-dot" aria-hidden="true" />
                    {modeLabel}
                  </span>
                  {categoryLabel && <span className="otv-tpl-pill">{categoryLabel}</span>}
                  <span className="otv-tpl-pill">{item.aspectRatio}</span>
                </div>

                <h2 className="otv-tpl-title" id="otv-tpl-dialog-title">{title}</h2>
                {subtitle && <p className="otv-tpl-desc">{subtitle}</p>}

                <div className="otv-tpl-metrics">
                  <div className="otv-tpl-metric">
                    <span className="otv-tpl-metric-label">
                      {hasWorkflow ? (zh ? '工作流节点' : 'Workflow Nodes') : (zh ? '创作模式' : 'Mode')}
                    </span>
                    <strong className="otv-tpl-metric-val">
                      {hasWorkflow ? `${item.nodeCount} ${zh ? '个节点' : 'nodes'}` : (zh ? 'AI 0-1 复刻' : 'AI Remix')}
                    </strong>
                  </div>
                  <div className="otv-tpl-metric">
                    <span className="otv-tpl-metric-label">{zh ? '预估单次成本' : 'Est. Cost'}</span>
                    <strong className="otv-tpl-metric-val">{item.estCost || '~$0.25'}</strong>
                  </div>
                  <div className="otv-tpl-metric">
                    <span className="otv-tpl-metric-label">{zh ? '输出画幅' : 'Aspect Ratio'}</span>
                    <strong className="otv-tpl-metric-val">{formatAspectLabel(item.aspectRatio, zh)}</strong>
                  </div>
                  <div className="otv-tpl-metric">
                    <span className="otv-tpl-metric-label">{metric4Label}</span>
                    <strong className="otv-tpl-metric-val" title={metric4Value}>{metric4Value}</strong>
                  </div>
                </div>

                <div className="otv-tpl-actions">
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    className="otv-tpl-cta-primary"
                    data-testid="use-preview-template"
                    disabled={busy}
                    loading={openingCaseId === item.id}
                    onClick={() => {
                      closingViaActionRef.current = true;
                      onClose();
                      onRemix(item);
                    }}
                  >
                    <RiSparkling2Line size={15} aria-hidden="true" />
                    {zh ? '一键做同款' : 'Remix Template'}
                  </Button>

                  <div className="otv-tpl-actions-row">
                    {canOpenCanvas ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        className="otv-tpl-cta-secondary"
                        data-testid="open-template-canvas"
                        disabled={busy}
                        onClick={() => {
                          closingViaActionRef.current = true;
                          onClose();
                          onOpenCanvas(item);
                        }}
                      >
                        {zh ? '直接打开原画布' : 'Open Canvas'}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        className="otv-tpl-cta-secondary"
                        onClick={() => void handleCopyPrompt()}
                      >
                        {copiedPrompt ? <RiCheckLine size={14} aria-hidden="true" /> : <RiFileCopyLine size={14} aria-hidden="true" />}
                        {copiedPrompt ? (zh ? '已复制提示词' : 'Prompt Copied') : (zh ? '复制提示词' : 'Copy Prompt')}
                      </Button>
                    )}

                    {item.sourceUrl && (
                      <a
                        className={`${buttonClasses('secondary', buttonSizes.md)} otv-tpl-icon-link`}
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={isMultiEpisode ? (zh ? '查看完整剧集' : 'View full series') : (zh ? '查看原页' : 'Open source')}
                        aria-label={isMultiEpisode ? (zh ? '查看完整剧集' : 'View full series') : (zh ? '查看原页' : 'Open source')}
                        data-testid="template-source-link"
                      >
                        <RiExternalLinkLine size={14} aria-hidden="true" />
                      </a>
                    )}

                    <IconButton
                      type="button"
                      variant="secondary"
                      size="md"
                      aria-label={zh ? '分享模板链接' : 'Share template'}
                      title={zh ? '复制模板链接' : 'Copy template link'}
                      icon={copiedShare ? <RiCheckLine size={14} /> : <RiShareLine size={14} />}
                      onClick={() => void handleShare()}
                    />
                  </div>

                  {item.sourceUrl && isMultiEpisode && (
                    <a
                      className="otv-tpl-series-link"
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span>{zh ? `查看完整剧集（${item.episodesLabel}）` : `View full series (${item.episodesLabel})`}</span>
                      <RiExternalLinkLine size={12} aria-hidden="true" />
                    </a>
                  )}
                </div>

                {resolvedModels.length > 0 && (
                  <div className="otv-tpl-section">
                    <span className="otv-tpl-section-label">{zh ? '使用模型' : 'Models'}</span>
                    <div className="otv-tpl-chips">
                      {resolvedModels.map((model) => (
                        <span key={model} className="otv-tpl-chip">{model}</span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="otv-tpl-section">
                  <span className="otv-tpl-section-label">{zh ? '快速替换要素' : 'Quick Remix Slots'}</span>
                  <div className="otv-tpl-slots">
                    {replaceableSlots.map((slot) => (
                      <div key={slot.label} className="otv-tpl-slot-row">
                        <span>{slot.label}</span>
                        <span className="otv-tpl-slot-hint">{slot.hint}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {isMultiEpisode && (
                  <p className="otv-tpl-footnote">
                    {zh ? '连载剧集模板仅收录第 1 集（EP01）作为预览参考。' : 'Serialized templates include Episode 1 (EP01) only.'}
                  </p>
                )}
              </aside>
            </div>

            {relatedItems.length > 0 && (
              <section className="otv-tpl-related">
                <div className="otv-tpl-related-head">
                  <h3>{zh ? '同类模板推荐' : 'Related Templates'}</h3>
                  {categoryLabel && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        onSelectCategory(item.category);
                        onClose();
                      }}
                    >
                      {zh ? `全部${categoryLabel}` : `All ${categoryLabel}`}
                      <RiArrowRightLine size={13} aria-hidden="true" />
                    </Button>
                  )}
                </div>
                <div className="otv-tpl-related-grid">
                  {relatedItems.map((rel) => {
                    const relTitle = zh ? rel.titleZh : rel.titleEn;
                    const relMode = resolveTemplateMode(rel);
                    const relMeta =
                      relMode === 'canvas'
                        ? `${rel.nodeCount} ${zh ? '节点' : 'nodes'} · ${zh ? '含画布' : 'Canvas'}`
                        : relMode === 'reference'
                          ? `${rel.nodeCount} ${zh ? '节点' : 'nodes'} · ${zh ? '画布参考' : 'Blueprint'}`
                          : `${rel.aspectRatio}${rel.durationLabel ? ` · ${rel.durationLabel}` : ''} · ${zh ? 'AI 复刻' : 'AI Remix'}`;
                    return (
                      <Button
                        key={rel.id}
                        type="button"
                        variant="plain"
                        className="otv-tpl-related-card"
                        onClick={() => onSelect(rel)}
                      >
                        <div className="otv-tpl-related-cover" style={{ background: rel.posterGradient }}>
                          {rel.coverImage ? (
                            <TemplateCoverImage
                              src={rel.coverImage}
                              objectPosition={rel.coverPosition}
                              fallback={<span className="otv-tpl-related-fallback">{relTitle}</span>}
                            />
                          ) : (
                            <span className="otv-tpl-related-fallback">{relTitle}</span>
                          )}
                        </div>
                        <strong className="otv-tpl-related-title" title={relTitle}>{relTitle}</strong>
                        <span className="otv-tpl-related-meta">{relMeta}</span>
                      </Button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}
