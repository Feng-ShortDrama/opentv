import { useScopedTimeout } from '../common/useScopedTimeout';
import { useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  Copy,
  FileText,
  FolderSync,
  Globe,
  Plug,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Button, buttonClasses, buttonSizes } from 'open-design-ui/button';
import { Link } from 'react-router';
import { homeTabToPath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';

const BUILT_IN_SKILLS = [
  {
    id: 'opentv-director',
    name: 'opentv-director',
    titleZh: 'OpenTV 无限画布导演技能',
    titleEn: 'OpenTV Canvas Director Skill',
    descZh: '将自然语言创意直接转化为画布节点工作流（文本 -> 分镜 -> 关键帧 -> 视频 -> 配音 -> FFmpeg 合成）。',
    descEn: 'Convert natural language ideas into wired canvas DAG workflows and run generation via MCP.',
  },
  {
    id: 'opentv-short-drama',
    name: 'opentv-short-drama',
    titleZh: '9:16 竖屏短剧全流程技能',
    titleEn: '9:16 Vertical Short Drama Playbook',
    descZh: '3秒黄金钩子开场、角色一致性、H3/HappyWan 低成本生视频与竖屏字幕安全区排版。',
    descEn: 'End-to-end vertical short drama pipeline with 3s viral hooks, H3/HappyWan clips, and FFmpeg merge.',
  },
  {
    id: 'opentv-comic-drama',
    name: 'opentv-comic-drama',
    titleZh: '国风/二次元漫剧制作技能',
    titleEn: 'Motion Comic Production Playbook',
    descZh: '小说/脚本拆解 -> Nano Banana 3 / GPT Image 2.6 定妆与条漫帧 -> 动效视频与旁白成片。',
    descEn: 'Novel-to-comic pipeline using Nano Banana 3 character sheets, dynamic panels, and voiceover.',
  },
];

const WORKSPACE_PLUGINS = [
  {
    id: 'local-folder-sync',
    icon: FolderSync,
    status: 'active' as const,
    titleZh: '本地文件夹双向同步 & 项目包',
    titleEn: 'Local Folder Sync & .opentv.zip',
    descZh: '挂载任意本地目录并通过 fs.watch 实时双向同步画布 JSON、素材与会话，支持单文件 .opentv.zip 打包迁移。',
    descEn: 'Mount any local folder with live fs.watch canvas/asset sync and portable .opentv.zip archives.',
  },
  {
    id: 'feishu-doc-importer',
    icon: FileText,
    status: 'upcoming' as const,
    titleZh: '飞书文档剧本导入插件',
    titleEn: 'Feishu / Lark Doc Script Plugin',
    descZh: '双模式（lark-cli / OpenAPI）直读飞书云文档剧本与角色设定集，粘贴链接一键拆成短漫剧工作流。',
    descEn: 'Read scripts & story bibles directly from Feishu/Lark Docs and turn them into shot workflows.',
  },
  {
    id: 'web-markdown-importer',
    icon: Globe,
    status: 'upcoming' as const,
    titleZh: '通用网页 & Markdown 剧本导入',
    titleEn: 'Web & Markdown Importer',
    descZh: '导入本地 Markdown、小说大纲或公开网页内容，自动提取角色/场景实体并生成分镜画布。',
    descEn: 'Import Markdown, outlines, or web articles to extract entities and seed storyboard canvases.',
  },
];

export function PluginsView() {
  const t = useI18n();
  const locale = useAppStore((s) => s.locale);
  const isZh = locale === 'zh-CN';
  const mcpConfig = useAppStore((s) => s.mcpConfig);
  const refreshAgents = useAppStore((s) => s.refreshAgents);
  const refreshMcpConfig = useAppStore((s) => s.refreshMcpConfig);
  const openModal = useAppStore((s) => s.openModal);

  const schedule = useScopedTimeout();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      schedule(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore
    }
  };

  const toolCount = mcpConfig?.tools?.length ?? 28;
  const hostCount = mcpConfig?.clients?.length ?? 8;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }} data-testid="plugins-view">
      <div className="otv-page-header">
        <div>
          <h1 className="otv-page-title">{t.plugins.title}</h1>
          <div className="otv-page-subtitle">{t.plugins.subtitle}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            icon={<RefreshCw size={14} aria-hidden="true" />}
            onClick={() => {
              void refreshAgents();
              void refreshMcpConfig();
            }}
          >
            <span>{t.app.refresh}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="lg"
            icon={<Bot size={14} aria-hidden="true" />}
            onClick={() => openModal('settings', 'agents')}
          >
            <span>{t.settings.creativeAgent}</span>
          </Button>
        </div>
      </div>

      {/* Dedicated MCP Hub Cross-Link Banner */}
      <section className="otv-card otv-card-pad" style={{ gap: 12 }}>
        <div className="otv-form-row" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Plug size={18} className="otv-accent-text" />
            <div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>
                {isZh ? 'MCP 无头接入中心已独立升级' : 'Dedicated Headless MCP Hub'}
              </div>
              <div className="otv-subtle" style={{ fontSize: 12, marginTop: 2 }}>
                {isZh
                  ? `含 ${toolCount} 个 Headless MCP 工具全景、${hostCount} 个外部 Agent 宿主一键写入与实时握手自检。`
                  : `Explore all ${toolCount} headless MCP tools, ${hostCount} agent host configs, and real-time handshake checks.`}
              </div>
            </div>
          </div>
          <Link
            to={homeTabToPath('mcp')}
            data-odui-component="button"
            className={buttonClasses('primary', buttonSizes.lg)}
            data-testid="goto-mcp-hub"
          >
            <span>{isZh ? '前往 MCP 页面' : 'Open MCP Hub'}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Workspace & Document Plugins */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
          {isZh ? '外部文档与工作区插件' : 'Workspace & Document Plugins'}
        </h2>
        <div className="otv-grid-3">
          {WORKSPACE_PLUGINS.map((plugin) => {
            const Icon = plugin.icon;
            const isActive = plugin.status === 'active';
            return (
              <div key={plugin.id} className="otv-card otv-card-pad" style={{ gap: 8 }}>
                <div className="otv-form-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <Icon size={15} className="otv-accent-text" />
                    <strong style={{ fontSize: 13 }}>{isZh ? plugin.titleZh : plugin.titleEn}</strong>
                  </div>
                  <span className={`otv-badge ${isActive ? 'otv-badge-success' : ''}`}>
                    {isActive ? (isZh ? '已启用' : 'Active') : isZh ? '即将上线' : 'Planned'}
                  </span>
                </div>
                <div className="otv-muted" style={{ fontSize: 12, lineHeight: 1.55 }}>
                  {isZh ? plugin.descZh : plugin.descEn}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Built-in Skills */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{t.plugins.builtInSkills}</h2>
        <div className="otv-grid-3">
          {BUILT_IN_SKILLS.map((skill) => {
            const uri = `opentv://skills/${skill.id.replace('opentv-', '')}`;
            return (
              <div key={skill.id} className="otv-card otv-card-pad" style={{ gap: 8 }}>
                <div className="otv-form-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Sparkles size={15} className="otv-accent-text" />
                    <strong style={{ fontSize: 13 }}>{isZh ? skill.titleZh : skill.titleEn}</strong>
                  </div>
                  <span className="otv-badge otv-badge-accent">SKILL.md</span>
                </div>
                <div className="otv-muted" style={{ fontSize: 12, lineHeight: 1.55 }}>
                  {isZh ? skill.descZh : skill.descEn}
                </div>
                <div className="otv-form-row" style={{ marginTop: 2 }}>
                  <code style={{ fontSize: 11, color: 'var(--otv-text-subtle)' }}>{uri}</code>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={copiedId === uri ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    onClick={() => void copyText(uri, uri)}
                  >
                    <span>{copiedId === uri ? t.app.copied : t.app.copy}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
