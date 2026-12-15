import { useRef, useState } from 'react';
import {
  Clapperboard,
  Download,
  FolderOpen,
  Layers,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button, buttonClasses } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { Tabs, TabsIndicator, TabsList, TabsTrigger } from 'open-design-ui/tabs';
import { useNavigate } from 'react-router';
import { api } from '../../api/client';
import { buildWorkspacePath } from '../../router/paths';
import { useAppStore, useI18n } from '../../store/useAppStore';

function formatCompactPath(rootDir: string): string {
  const parts = rootDir.split('/').filter(Boolean);
  if (parts.length <= 2) return rootDir;
  return `~/${parts.slice(-2).join('/')}`;
}

export function ProjectsView() {
  const t = useI18n();
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const projects = useAppStore((s) => s.projects);
  const projectsLoaded = useAppStore((s) => s.projectsLoaded);
  const createProject = useAppStore((s) => s.createProject);
  const deleteProject = useAppStore((s) => s.deleteProject);
  const importProjectZip = useAppStore((s) => s.importProjectZip);
  const openModal = useAppStore((s) => s.openModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<string>('all');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const counts = {
    all: projects.length,
    'short-drama': projects.filter((p) => p.kind === 'short-drama').length,
    'comic-drama': projects.filter((p) => p.kind === 'comic-drama').length,
    video: projects.filter((p) => p.kind === 'video').length,
  };

  const filtered = projects.filter((p) => {
    if (kindFilter !== 'all' && p.kind !== kindFilter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return p.name.toLowerCase().includes(q) || p.rootDir.toLowerCase().includes(q);
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="projects-view">
      <div className="otv-page-header">
        <div>
          <h1 className="otv-page-title">{t.home.allProjects}</h1>
          <div className="otv-page-subtitle">
            {locale === 'zh-CN'
              ? '所有项目均存储在本地目录中，支持直接用外部 Agent 读写与 .opentv.zip 打包分享'
              : 'Every project lives in a real local folder with portable .opentv.zip export'}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            icon={<FolderOpen size={14} aria-hidden="true" />}
            onClick={() => openModal('link-folder')}
          >
            <span>{t.home.linkFolder}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            icon={<Upload size={14} aria-hidden="true" />}
            onClick={() => fileRef.current?.click()}
          >
            <span>{t.home.importZip}</span>
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".zip,.opentv.zip"
            style={{ display: 'none' }}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.currentTarget.value = '';
              if (!f) return;
              try {
                const imported = await importProjectZip(f);
                const cid =
                  useAppStore.getState().activeCanvasId ??
                  imported.activeCanvasId ??
                  imported.canvases?.[0]?.id;
                void navigate(buildWorkspacePath(imported.id, 'canvas', cid));
              } catch (err) {
                pushToast(err instanceof Error ? err.message : 'Import failed', 'error');
              }
            }}
          />
          <Button
            type="button"
            variant="primary"
            size="lg"
            icon={<Plus size={14} aria-hidden="true" />}
            onClick={async () => {
              const created = await createProject({
                name: locale === 'zh-CN' ? `新建项目 ${projects.length + 1}` : `Project ${projects.length + 1}`,
                kind: 'short-drama',
                aspectRatio: '9:16',
              });
              const cid =
                useAppStore.getState().activeCanvasId ??
                created.activeCanvasId ??
                created.canvases?.[0]?.id;
              void navigate(buildWorkspacePath(created.id, 'canvas', cid));
            }}
          >
            <span>{t.app.newProject}</span>
          </Button>
        </div>
      </div>

      <div className="otv-filter-bar">
        <Tabs
          variant="pill"
          size="sm"
          value={kindFilter}
          onValueChange={(value) => setKindFilter(String(value))}
          className="otv-od-tabs-scroll"
        >
          <TabsList aria-label={t.home.allProjects}>
            <TabsIndicator />
            {(
              [
                { id: 'all', label: t.assets.all, count: counts.all },
                { id: 'short-drama', label: locale === 'zh-CN' ? '短剧' : 'Short Drama', count: counts['short-drama'] },
                { id: 'comic-drama', label: locale === 'zh-CN' ? '漫剧' : 'Motion Comic', count: counts['comic-drama'] },
                { id: 'video', label: locale === 'zh-CN' ? '视频' : 'Video', count: counts.video },
              ] as const
            ).map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id}>
                <span>{tab.label}</span>
                <span className="otv-pill-count">{tab.count}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="otv-search-wrap" style={{ width: 240 }}>
          <Search size={14} className="otv-subtle" />
          <input
            type="text"
            placeholder={t.home.searchProjects}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {!projectsLoaded && projects.length === 0 ? (
        <div className="otv-grid-3" aria-busy="true">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="otv-project-skeleton">
              <div className="otv-project-skeleton-thumb" />
              <div className="otv-project-skeleton-line" style={{ width: '62%' }} />
              <div className="otv-project-skeleton-line" style={{ width: '38%', height: 10 }} />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="otv-card otv-card-pad" style={{ padding: 48, alignItems: 'center', gap: 10 }}>
          <Clapperboard size={24} className="otv-subtle" />
          <p className="otv-muted" style={{ margin: 0 }}>{t.home.noProjects}</p>
        </div>
      ) : (
        <div className="otv-grid-3">
          {filtered.map((p) => {
            const coverSrc = p.coverAssetPath ? api.getAssetFileUrl(p.id, p.coverAssetPath) : undefined;
            return (
              <div
                key={p.id}
                data-testid={`project-card-${p.id}`}
                className="otv-card otv-card-interactive"
                role="button"
                tabIndex={0}
                onClick={() =>
                  void navigate(
                    buildWorkspacePath(p.id, 'canvas', p.activeCanvasId ?? p.canvases?.[0]?.id),
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void navigate(
                      buildWorkspacePath(p.id, 'canvas', p.activeCanvasId ?? p.canvases?.[0]?.id),
                    );
                  }
                }}
              >
                <div className="otv-media-stage">
                  {coverSrc ? (
                    <img src={coverSrc} alt={p.name} />
                  ) : (
                    <Clapperboard size={28} className="otv-subtle" />
                  )}
                  <span className="otv-media-badge">{p.aspectRatio}</span>
                </div>

                <div className="otv-asset-body" style={{ padding: '12px 14px', gap: 8 }}>
                  <div className="otv-form-row" style={{ gap: 8 }}>
                    <strong
                      style={{
                        fontSize: 13.5,
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={p.name}
                    >
                      {p.name}
                    </strong>
                    <span className="otv-badge" style={{ height: 22, fontSize: 11 }}>
                      ${(p.totalCostUsd ?? 0).toFixed(4)}
                    </span>
                  </div>

                  <div
                    className="otv-subtle"
                    style={{
                      fontSize: 11.5,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={p.rootDir}
                  >
                    {formatCompactPath(p.rootDir)}
                  </div>

                  <div className="otv-form-row" style={{ marginTop: 2 }}>
                    <span
                      className="otv-muted"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5 }}
                    >
                      <Layers size={12} />
                      <span>
                        {p.canvases?.length ?? 1} {t.workspace.canvasPrefix}
                      </span>
                    </span>

                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 2 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <a
                        data-odui-component="icon-button"
                        className={buttonClasses('ghost', 'size-ctl')}
                        href={api.getExportProjectUrl(p.id)}
                        download
                        title="Export .opentv.zip"
                        aria-label="Export .opentv.zip"
                      >
                        <Download size={13} aria-hidden="true" />
                      </a>
                      <IconButton
                        type="button"
                        variant="ghost"
                        size="md"
                        onClick={() => void deleteProject(p.id)}
                        title={t.app.delete}
                        aria-label={t.app.delete}
                        icon={<Trash2 size={13} aria-hidden="true" />}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
