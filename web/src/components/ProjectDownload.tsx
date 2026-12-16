import { useEffect, useRef, useState } from 'react';
import RiDownload2Line from 'open-design-ui/icons/download-2-line';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { api, JobCancelledError } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../store/useI18n';
import { trackUiClick } from '../tracking/tracert';

export function ProjectDownload({ projectId, projectLabel, disabled }: {
  projectId: string;
  projectLabel?: string;
  disabled?: boolean;
}) {
  const t = useI18n();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [projectId]);
  const locale = useAppStore(s => s.locale);
  const pushToast = useAppStore(s => s.pushToast);
  const job = useAppStore(s => s.jobs.find(j => j.projectId === projectId && j.kind === 'export' && !j.finishedAt));
  const label = locale === 'zh-CN' ? '下载项目包 (.opentv.zip)' : 'Download .opentv.zip';

  async function download() {
    trackUiClick(projectLabel ? 'projects' : 'export_modal', 'download_bundle', {
      work_id: projectId,
    });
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
  return projectLabel ? (
    <IconButton
      type="button"
      variant="ghost"
      size="sm"
      title={t.home.exportProject}
      aria-label={`${t.home.exportProject} ${projectLabel}`}
      disabled={disabled || busy}
      onClick={() => void download()}
      icon={progress ? <span>{progress}</span> : <RiDownload2Line size={13} aria-hidden="true" />}
    />
  ) : (
    <Button
      data-testid="export-bundle-download"
      type="button"
      variant="primary"
      size="sm"
      disabled={disabled || busy}
      onClick={() => void download()}
      icon={<RiDownload2Line size={14} aria-hidden="true" />}
    >
      <span>{progress ?? label}</span>
    </Button>
  );
}
