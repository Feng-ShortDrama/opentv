import { useEffect, useRef, useState } from 'react';
import { Archive, Download } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { api, JobCancelledError } from '../api/client';
import { useAppStore } from '../store/useAppStore';

export function ProjectDownload({ projectId, compact, bundle, disabled }: { projectId: string; compact?: boolean; bundle?: boolean; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [projectId]);
  const locale = useAppStore(s => s.locale);
  const pushToast = useAppStore(s => s.pushToast);
  const job = useAppStore(s => s.jobs.find(j => j.projectId === projectId && j.kind === 'export' && !j.finishedAt));
  const label = locale === 'zh-CN' ? '下载 ZIP' : 'Download ZIP';

  async function download() {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const { downloadUrl, filename } = await api.exportProject(projectId, controller.signal);
      if (controller.signal.aborted) return;
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = filename;
      link.click();
    } catch (error) {
      if (controller.signal.aborted || error instanceof JobCancelledError || (error instanceof Error && error.name === 'AbortError')) return;
      pushToast(error instanceof Error ? error.message : 'Export failed', 'error');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const progress = busy ? `${job?.progress ?? 0}%` : undefined;
  return compact ? (
    <IconButton
      type="button"
      variant="ghost"
      size="md"
      title={label}
      aria-label={label}
      disabled={busy || disabled}
      onClick={() => void download()}
      icon={progress ? <span>{progress}</span> : <Download size={13} aria-hidden="true" />}
    />
  ) : (
    <Button
      data-testid={bundle ? "export-bundle-download" : "download-project"}
      type="button"
      variant={bundle ? "primary" : "secondary"}
      size={bundle ? "sm" : "lg"}
      disabled={busy || disabled}
      onClick={() => void download()}
      icon={bundle ? <Download size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />}
    >
      <span>{progress ?? (bundle ? (locale === 'zh-CN' ? '下载项目包 (.opentv.zip)' : 'Download .opentv.zip') : label)}</span>
    </Button>
  );
}
