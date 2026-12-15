import { useState } from 'react';
import { Award, BookOpen, Play } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { CardCover } from './CardCover';
import { TemplateGallery } from './TemplateGallery';
import { useNavigate } from 'react-router';
import type { AspectRatio, CanvasEdge, CanvasNode } from '@shared/types';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';

interface ShowcaseTemplate {
  id: string;
  kind: 'short-drama' | 'comic-drama' | 'video';
  aspectRatio: AspectRatio;
  cover: string;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  buildGraph: (aspectRatio: AspectRatio) => { nodes: CanvasNode[]; edges: CanvasEdge[] };
}

const TEMPLATES: ShowcaseTemplate[] = [
  {
    id: 'tpl-neon-rain',
    kind: 'short-drama',
    aspectRatio: '9:16',
    cover: '/stills/neon-rain.webp',
    titleZh: '霓虹雨夜',
    titleEn: 'Neon Rain',
    subtitleZh: '都市悬疑短剧',
    subtitleEn: 'Mystery drama',
    buildGraph: (aspectRatio) => {
      const nodes: CanvasNode[] = [
        {
          id: 'tpl-text-1',
          type: 'text',
          position: { x: 60, y: 180 },
          data: {
            label: '故事大纲 · 霓虹雨夜',
            nodeType: 'text',
            status: 'idle',
            prompt:
              '霓虹雨夜都市悬疑短剧：凌晨两点暴雨街巷，侦探林夜收到失踪妹妹的加密定位芯片，黑客少女苏晚撑着半透明伞现身警告：别相信记忆。',
            aspectRatio,
          },
        },
        {
          id: 'tpl-img-1',
          type: 'image',
          position: { x: 410, y: 80 },
          data: {
            label: '分镜1 · 雨夜回眸首帧',
            nodeType: 'image',
            status: 'idle',
            model: 'google/nano-banana-3/text-to-image',
            mode: 'text-to-image',
            aspectRatio,
            prompt:
              '雨夜霓虹街头，身穿深黑风衣的冷峻东亚男侦探撑伞停步回头，潮湿柏油路面反射青蓝与琥珀霓虹光斑，35mm电影感，9:16 竖屏构图',
          },
        },
        {
          id: 'tpl-vid-1',
          type: 'video',
          position: { x: 760, y: 80 },
          data: {
            label: '分镜1 · H3 推镜视频',
            nodeType: 'video',
            status: 'idle',
            model: 'minimax/h3-developer/image-to-video',
            mode: 'image-to-video',
            aspectRatio,
            durationSec: 5,
            prompt: '镜头缓慢向侦探眼部推近，细密雨丝斜落，风衣下摆随风轻晃，霓虹倒影在积水路面荡漾',
          },
        },
        {
          id: 'tpl-aud-1',
          type: 'audio',
          position: { x: 760, y: 340 },
          data: {
            label: '悬疑旁白 TTS',
            nodeType: 'audio',
            status: 'idle',
            model: 'google/gemini-2.5-flash-tts',
            mode: 'text-to-speech',
            prompt: '三年前那场雨夜，失踪的并不是一个人，而是整段被抹去的记忆。',
          },
        },
        {
          id: 'tpl-ed-1',
          type: 'editor',
          position: { x: 1120, y: 200 },
          data: {
            label: 'FFmpeg 成片剪辑器',
            nodeType: 'editor',
            status: 'idle',
            aspectRatio,
          },
        },
      ];
      const edges: CanvasEdge[] = [
        { id: 'e1', source: 'tpl-text-1', target: 'tpl-img-1' },
        { id: 'e2', source: 'tpl-img-1', target: 'tpl-vid-1' },
        { id: 'e3', source: 'tpl-text-1', target: 'tpl-aud-1' },
        { id: 'e4', source: 'tpl-vid-1', target: 'tpl-ed-1' },
        { id: 'e5', source: 'tpl-aud-1', target: 'tpl-ed-1' },
      ];
      return { nodes, edges };
    },
  },
  {
    id: 'tpl-cyber-changan',
    kind: 'comic-drama',
    aspectRatio: '9:16',
    cover: '/stills/cyber-changan.webp',
    titleZh: '赛博长安',
    titleEn: "Cyber Chang'an",
    subtitleZh: '国风漫剧',
    subtitleEn: 'Historical sci-fi comic',
    buildGraph: (aspectRatio) => {
      const nodes: CanvasNode[] = [
        {
          id: 'comic-dir-1',
          type: 'director',
          position: { x: 80, y: 180 },
          data: {
            label: 'AI 漫剧导演台',
            nodeType: 'director',
            status: 'idle',
            model: 'deepseek-ai/deepseek-v4.1-flash',
            prompt: '国风赛博漫剧《赛博长安》：朱雀大街全息灯笼下，玄墨唐装机械臂剑客沈清迎战机关傀儡。',
            aspectRatio,
          },
        },
        {
          id: 'comic-img-1',
          type: 'image',
          position: { x: 440, y: 100 },
          data: {
            label: '漫剧主视觉 · 飞檐剑客',
            nodeType: 'image',
            status: 'idle',
            model: 'openai/gpt-image-2.5-flare/text-to-image',
            mode: 'text-to-image',
            aspectRatio,
            prompt:
              '国风赛博漫剧厚涂插画，玄墨金纹唐装剑客立于朱雀大街飞檐之上，左臂精密机械义体泛起青铜微光，全息灯笼矩阵闪烁',
          },
        },
        {
          id: 'comic-vid-1',
          type: 'video',
          position: { x: 780, y: 100 },
          data: {
            label: 'HappyWan 漫剧动效',
            nodeType: 'video',
            status: 'idle',
            model: 'alibaba/happywan/image-to-video',
            mode: 'image-to-video',
            aspectRatio,
            durationSec: 5,
            prompt: '剑客披风猎猎作响，青铜机械臂亮起灵纹光束，镜头环绕推进，漫剧打击顿挫感',
          },
        },
        {
          id: 'comic-ed-1',
          type: 'editor',
          position: { x: 1120, y: 160 },
          data: {
            label: '漫剧成片合成',
            nodeType: 'editor',
            status: 'idle',
            aspectRatio,
          },
        },
      ];
      const edges: CanvasEdge[] = [
        { id: 'ce1', source: 'comic-dir-1', target: 'comic-img-1' },
        { id: 'ce2', source: 'comic-img-1', target: 'comic-vid-1' },
        { id: 'ce3', source: 'comic-vid-1', target: 'comic-ed-1' },
      ];
      return { nodes, edges };
    },
  },
];

export function CommunityView({ mode }: { mode: 'academy' | 'featured' | 'challenge' }) {
  const t = useI18n();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const createProject = useAppStore((s) => s.createProject);
  const setNodes = useAppStore((s) => s.setNodes);
  const setEdges = useAppStore((s) => s.setEdges);
  const pushToast = useAppStore((s) => s.pushToast);

  const [openingId, setOpeningId] = useState<string | null>(null);

  const handleOpenTemplate = async (tpl: ShowcaseTemplate) => {
    setOpeningId(tpl.id);
    try {
      const created = await createProject({
        name: locale === 'zh-CN' ? tpl.titleZh : tpl.titleEn,
        kind: tpl.kind,
        aspectRatio: tpl.aspectRatio,
        description: locale === 'zh-CN' ? tpl.subtitleZh : tpl.subtitleEn,
      });
      const graph = tpl.buildGraph(tpl.aspectRatio);
      setNodes(graph.nodes, false);
      setEdges(graph.edges, true);
      const cid =
        useAppStore.getState().activeCanvasId ?? created.activeCanvasId ?? created.canvases?.[0]?.id;
      void navigate(buildWorkspacePath(created.id, 'canvas', cid));
      pushToast(
        locale === 'zh-CN' ? '已创建项目' : 'Project created',
        'success',
      );
    } finally {
      setOpeningId(null);
    }
  };

  if (mode === 'challenge') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div
          className="otv-card otv-card-pad"
          style={{ background: 'var(--otv-grad-promo)', padding: 24, gap: 10 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Award size={20} style={{ color: 'var(--otv-gold)' }} />
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{t.community.challengeTitle}</h1>
          </div>
          <p className="otv-muted" style={{ margin: 0, maxWidth: 680 }}>
            {locale === 'zh-CN'
              ? '使用 OpenTV + MiniMax H3 ($0.015/s) / HappyWan ($0.045/s) 制作 30 秒以上完整短剧或漫剧，单集成本控制在 $0.5 以内即可参赛。'
              : 'Produce a 30s+ short drama or motion comic under $0.50 per episode using OpenTV and 1/10-cost video models.'}
          </p>
        </div>

        <div className="otv-grid-2">
          {TEMPLATES.map((tpl) => (
            <div key={tpl.id} className="otv-card otv-card-pad" style={{ gap: 12 }}>
              <div className="otv-featured-poster"><CardCover src={tpl.cover} /></div>
              <strong>{locale === 'zh-CN' ? tpl.titleZh : tpl.titleEn}</strong>
              <div className="otv-muted" style={{ fontSize: 12 }}>
                {locale === 'zh-CN' ? tpl.subtitleZh : tpl.subtitleEn}
              </div>
              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={openingId === tpl.id}
                icon={openingId === tpl.id ? undefined : <Play size={13} aria-hidden="true" />}
                onClick={() => void handleOpenTemplate(tpl)}
              >
                <span>{t.community.oneClickUse}</span>
              </Button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'academy') {
    const lessons = [
      {
        title: locale === 'zh-CN' ? '01 · 5 分钟搭建 9:16 短剧 DAG 工作流' : '01 · Build a 9:16 Short Drama DAG in 5 Minutes',
        body: locale === 'zh-CN'
          ? '从文本节点输入剧本 -> AI 导演台自动拆解分镜 -> 首帧生图 -> H3 生视频 -> FFmpeg 一键拼接导出。'
          : 'Text prompt -> AI Director shotlist -> Keyframe image -> H3 clip -> FFmpeg final stitch.',
      },
      {
        title: locale === 'zh-CN' ? '02 · 如何用 @model / @node / @asset 让 Agent 精准编排' : '02 · Precision Orchestration with @ Mentions',
        body: locale === 'zh-CN'
          ? '在右侧 Agent 对话框输入 @ 可自动补全低成本模型、画布节点和本地资产，直接修改并运行画布。'
          : 'Use @ in the Agent composer to attach models, nodes, and local assets directly into execution.',
      },
      {
        title: locale === 'zh-CN' ? '03 · 接入 Codex / Antigravity / Claude Code MCP' : '03 · Connect Codex / Antigravity / Claude Code via MCP',
        body: locale === 'zh-CN'
          ? '在「插件扩展」复制配置，外部 Coding Agent 即可通过 18 个原子 MCP 工具直接操控项目目录与画布。'
          : 'Copy the MCP config in Plugins & MCP so external coding agents control your local canvas directly.',
      },
    ];

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BookOpen size={20} style={{ color: 'var(--otv-cyan)' }} />
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{t.community.academyTitle}</h1>
        </div>
        <div className="otv-grid-3">
          {lessons.map((l) => (
            <div key={l.title} className="otv-card otv-card-pad" style={{ gap: 8 }}>
              <strong>{l.title}</strong>
              <p className="otv-muted" style={{ margin: 0, fontSize: 12 }}>{l.body}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return <TemplateGallery library />;
}
