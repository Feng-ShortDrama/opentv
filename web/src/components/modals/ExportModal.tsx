import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, Film, Sparkles, X } from 'lucide-react';
import { Button, buttonClasses, buttonSizes } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import type { AssetItem, AssetRef } from '@shared/types';
import { api } from '../../api/client';
import { useCanvasSaveStatus, useAppStore, useI18n } from '../../store/useAppStore';
import { isPaidMultimodalPlan } from '../../utils/monetization';
import { AttributedOutboundLink } from '../common/AttributedOutboundLink';
import { SelectDropdown } from '../common/SelectDropdown';
import { exportPlan, exportSizes, fileStem } from './exportPlan';
import './export-modal.css';

function time(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function Preview({ asset, url, zh }: { asset: AssetRef; url: string; zh: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span>{zh ? '无法预览，请检查素材' : 'Preview unavailable. Check the source.'}</span>;
  return asset.kind === 'image'
    ? <img src={url} alt={asset.name} onError={() => setFailed(true)} />
    : <video src={url} aria-label={asset.name} controls playsInline preload="metadata" onError={() => setFailed(true)} />;
}

export function ExportModal() {
  const t = useI18n();
  const zh = useAppStore(s => s.locale === 'zh-CN');
  const project = useAppStore(s => s.getActiveProject());
  const canvas = useAppStore(s => s.getActiveCanvas());
  const projectAssets = useAppStore(s => s.projectAssets);
  const accountStatus = useAppStore(s => s.accountStatus);
  const stitchCanvas = useAppStore(s => s.stitchCanvas);
  const saveStatus = useCanvasSaveStatus();
  const projectSync = useAppStore(s => s.syncState);
  const sync = saveStatus === 'synced' ? projectSync : saveStatus;
  const close = useAppStore(s => s.closeModal);
  const [name, setName] = useState(() => fileStem(project?.name ?? '').slice(0, 76));
  const [destination, setDestination] = useState('local');
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<AssetItem>();
  const [upgradeDismissed, setUpgradeDismissed] = useState(() => {
    try {
      return localStorage.getItem('opentv.firstExportUpgradeDismissed') === '1';
    } catch {
      return false;
    }
  });
  const showFirstExportUpgrade =
    Boolean(result) && !upgradeDismissed && !isPaidMultimodalPlan(accountStatus?.plan);
  const dismissFirstExportUpgrade = () => {
    setUpgradeDismissed(true);
    try {
      localStorage.setItem('opentv.firstExportUpgradeDismissed', '1');
    } catch {
      // ignore storage errors
    }
  };

  // Disabling the focused button can move focus to the document. Keep Escape
  // from dismissing an in-flight export through the global workspace shortcut.
  useEffect(() => {
    if (!busy) return;
    const guard = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.stopPropagation();
    };
    window.addEventListener('keydown', guard, true);
    return () => window.removeEventListener('keydown', guard, true);
  }, [busy]);

  if (!project || !canvas) return null;
  const { sources, stills, duration, missing, editors, audioCount } = exportPlan(canvas.nodes);
  const current = Math.min(index, sources.length - 1);
  const preview = result ?? sources[current];
  const ratio = project.aspectRatio === 'auto' ? '9:16' : project.aspectRatio;
  const local = destination === 'local';
  const editor = editors.find(n => n.id === destination);
  const stem = fileStem(name);
  const file = stem ? stem + '.mp4' : '';
  const blocked = !sources.length || sync !== 'synced' || (local ? !file : !editor);
  const url = (asset: AssetRef) => api.getAssetFileUrl(project.id, asset);
  const videos = (projectAssets[project.id] ?? []).filter(a => a.kind === 'video')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const finished = videos.filter(a => a.category === 'final' || a.role === 'final');
  const originals = videos.filter(a => a.category !== 'final' && a.role !== 'final');

  const handleExport = async () => {
    if (busy || blocked) return;
    setBusy(true);
    setFailed(false);
    try {
      // Keep server-generated unique paths. The editable name belongs to the download only.
      const asset = await stitchCanvas({
        aspectRatio: ratio, clipPaths: sources.map(a => a.relativePath), nodeId: editor?.id,
      });
      if (!asset) {
        setFailed(true);
        return;
      }
      setResult(asset);
      if (local) {
        const link = document.createElement('a');
        link.href = url(asset);
        link.download = file;
        link.click();
      }
    } finally {
      setBusy(false);
    }
  };

  const durationSec = result ? result.durationSec : duration;
  return (
    <div className="otv-modal-backdrop" data-testid="export-modal"
      onClick={e => { if (!busy && e.target === e.currentTarget) close(); }}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape' && !busy && !e.defaultPrevented && !e.nativeEvent.isComposing) close();
      }}>
      <div className="otv-modal otv-export" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <div className="otv-modal-header">
          <h2 className="otv-modal-title" id="export-title">
            {result ? (zh ? '成片已导出' : 'Export complete') : t.modals.exportTitle}
          </h2>
          <IconButton type="button" variant="ghost" size="xs" aria-label={t.app.close} disabled={busy}
            icon={<X size={16} aria-hidden="true" />} onClick={close} />
        </div>
        <div className="otv-modal-body">
          <div className="otv-export-layout">
            <div className="otv-export-view">
              <div className="otv-export-preview">
                {preview ? <Preview key={preview.relativePath} asset={preview} url={url(preview)} zh={zh} /> :
                  <><Film size={24} /><span>{zh ? '暂无可导出的画面' : 'No footage yet'}</span></>}
              </div>
              {!result && sources.length > 0 && (
                <div className="otv-export-strip">
                  <IconButton type="button" variant="ghost" size="xs" aria-label={zh ? '上一镜' : 'Previous shot'}
                    disabled={current <= 0} icon={<ChevronLeft size={14} />} onClick={() => setIndex(current - 1)} />
                  <span aria-live="polite">{zh ? '素材预览' : 'Source preview'} · {current + 1} / {sources.length}</span>
                  <IconButton type="button" variant="ghost" size="xs" aria-label={zh ? '下一镜' : 'Next shot'}
                    disabled={current + 1 >= sources.length} icon={<ChevronRight size={14} />} onClick={() => setIndex(current + 1)} />
                </div>
              )}
            </div>
            <div className="otv-export-fields">
              {result ? (
                <>
                  <strong>{local ? file : result.name}</strong>
                  <span role="status">{local
                    ? (zh ? '已请求下载。若未开始，可重新下载。' : 'Download requested. You can download again if needed.')
                    : (zh ? `已更新画布节点「${editor?.data.label}」` : `Updated canvas node “${editor?.data.label}”`)}</span>
                  <span className="otv-muted">MP4 · {result.width} × {result.height} · 24 fps</span>
                  <a className={buttonClasses('secondary', buttonSizes.sm)} data-odui-component="link-button"
                    data-testid="export-download" href={url(result)} download={local ? file : result.name}>
                    <Download size={14} /> {zh ? '下载 MP4' : 'Download MP4'}
                  </a>
                  {showFirstExportUpgrade && (
                    <div
                      className="otv-card otv-card-pad"
                      style={{
                        marginTop: 'var(--od-space-10)',
                        background: 'var(--otv-grad-banner)',
                        borderColor: 'var(--otv-accent)',
                        gap: 'var(--od-space-8)',
                      }}
                      data-testid="export-first-upgrade-card"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-6)' }}>
                        <Sparkles size={14} style={{ color: 'var(--otv-cyan)', flexShrink: 0 }} aria-hidden="true" />
                        <strong style={{ fontSize: 'var(--od-text-sm)' }}>
                          {zh ? '首片已达成！批量做整集短剧更快' : 'First cut ready! Scale up your series'}
                        </strong>
                      </div>
                      <span className="otv-muted" style={{ fontSize: 'var(--od-text-xs)' }}>
                        {zh
                          ? '本地导出永久免费。升级 OpenDesign Plus 可免配密钥直连全套图/视/音模型，享更高并发队列。'
                          : 'Local export stays free forever. Upgrade to OpenDesign Plus for zero-key multimodal models and higher concurrency.'}
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--od-space-6)' }}>
                        <AttributedOutboundLink
                          targetKind="billing_plan"
                          hookId="export_first_upgrade"
                          area="export_modal"
                          element="export_first_upgrade"
                          recommendedPlan="plus"
                          variant="primary"
                          size="sm"
                          icon={<ArrowUpRight size={12} aria-hidden="true" />}
                        >
                          <span>{zh ? '升级 Plus 解锁多模态' : 'Upgrade to Plus'}</span>
                        </AttributedOutboundLink>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={dismissFirstExportUpgrade}
                        >
                          <span>{zh ? '不再提示' : 'Dismiss'}</span>
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="otv-export-row">
                    <span>{zh ? '导出位置' : 'Destination'}</span>
                    <SelectDropdown value={destination} disabled={busy || !sources.length || !editors.length} onValueChange={setDestination}
                      ariaLabel={zh ? '导出位置' : 'Destination'} testId="export-destination" options={[
                        { value: 'local', label: zh ? '本地下载' : 'Local download' },
                        ...editors.map(n => ({ value: n.id, label: (zh ? '画布 · ' : 'Canvas · ') + n.data.label })),
                      ]} />
                  </div>
                  {local ? (
                    <label className="otv-export-row">
                      <span>{zh ? '文件名' : 'File name'}</span>
                      <input className="otv-input" value={name} maxLength={76} disabled={busy || !sources.length}
                        autoFocus data-testid="export-filename" aria-invalid={!file} onChange={e => setName(e.target.value)} />
                    </label>
                  ) : <span className="otv-muted">{zh ? '将用新成片更新所选合成节点，原文件仍保留在项目中。' : 'Updates the selected editor node. Previous files remain in the project.'}</span>}
                  <div className="otv-export-row"><span>{zh ? '格式' : 'Format'}</span>MP4</div>
                  <div className="otv-export-row"><span>{zh ? '分辨率' : 'Resolution'}</span>{exportSizes[ratio]} · {ratio}</div>
                  <div className="otv-export-row"><span>{zh ? '帧率' : 'Frame rate'}</span>24 fps</div>
                  <div className="otv-export-row"><span>{zh ? '声音' : 'Audio'}</span>
                    {audioCount ? (zh ? `混入 ${audioCount} 条音轨` : `Mix in ${audioCount} audio track${audioCount === 1 ? '' : 's'}`)
                      : stills ? (zh ? '无声' : 'Silent') : (zh ? '保留原声' : 'Source audio')}
                  </div>
                </>
              )}
            </div>
          </div>
          {!result && <div className="otv-export-notice" role="status">
            {!sources.length ? (zh ? '返回画布，先给视频或图片节点添加素材。' : 'Add video or image nodes with media to your canvas.')
              : sync === 'error' ? (zh ? '画布保存失败，请检查本地服务。' : 'Save failed. Check the local service.')
              : sync === 'syncing' ? (zh ? '正在保存画布…' : 'Saving canvas…')
              : failed ? (zh ? '导出失败，请检查素材和本地服务后重试。' : 'Export failed. Check your files and local service, then retry.')
              : local && !file ? (zh ? '请输入文件名。' : 'Enter a file name.')
              : stills ? (zh ? '当前仅使用图片，每张显示 3 秒。' : 'Images only. Each image lasts 3 seconds.')
              : missing ? (zh ? `有 ${missing} 个视频节点缺少素材，仅导出现有片段。` : `${missing} video nodes have no media. Only available clips will be exported.`)
              : null}
          </div>}
          {!busy && !result && (
            <details className="otv-export-files">
              <summary>{zh ? '项目包与历史文件' : 'Project archive and previous files'}</summary>
              <div className="otv-form-row">
                <span>{zh ? '项目包包含全部素材和 Agent 会话记录' : 'Archive includes all media and agent conversations'}</span>
                <a href={api.getExportProjectUrl(project.id)} download={`${project.name}.opentv.zip`}>{zh ? '下载 ZIP' : 'Download ZIP'}</a>
              </div>
              {[finished, originals].map((group, i) => group.length > 0 && (
                <div key={i}>
                  <strong>{i ? (zh ? '视频素材' : 'Source videos') : (zh ? '历史成片' : 'Previous exports')}</strong>
                  {group.map(a => <div className="otv-form-row" key={a.id}>
                    <span className="otv-tab-label">{a.name}</span>
                    <a href={url(a)} download={a.name} aria-label={`${zh ? '下载' : 'Download'} ${a.name}`}>{zh ? '下载' : 'Download'}</a>
                  </div>)}
                </div>
              ))}
            </details>
          )}
        </div>
        <div className="otv-modal-footer">
          <span className="otv-muted">
            {durationSec ? `${zh ? '时长' : 'Duration'}${result ? ' ' : zh ? '约 ' : ' ~ '}${time(Math.round(durationSec))}` : null}
            {result?.sizeBytes ? ` · ${(result.sizeBytes / 1048576).toFixed(1)} MB` : null}
          </span>
          {result ? (
            <Button type="button" variant="primary" size="sm" onClick={close}>{zh ? '完成' : 'Done'}</Button>
          ) : (
            <>
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={close}>
                {sources.length ? (zh ? '取消' : 'Cancel') : (zh ? '返回画布' : 'Back to canvas')}
              </Button>
              <Button type="button" variant="primary" size="sm" data-testid="export-confirm"
                disabled={busy || blocked} loading={busy} onClick={handleExport}>
                {busy ? (zh ? '正在导出…' : 'Exporting…') : failed ? (zh ? '重试' : 'Retry') : (zh ? '导出' : 'Export')}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
