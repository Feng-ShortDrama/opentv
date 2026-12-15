import { useState } from 'react';
import { Archive, Download } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';

export function ProjectDownload({ projectId, compact }: { projectId: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const locale = useAppStore(s => s.locale);
  const pushToast = useAppStore(s => s.pushToast);
  const job = useAppStore(s => s.jobs.find(j => j.projectId === projectId && j.kind === 'export'));
  const label = locale === 'zh-CN' ? '下载 ZIP' : 'Download ZIP';

  async function download() {
    setBusy(true);
    try {
      const { downloadUrl, filename } = await api.exportProject(projectId);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = filename;
      link.click();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Export failed', 'error');
    } finally {
      setBusy(false);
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
      disabled={busy}
      onClick={() => void download()}
      icon={progress ? <span>{progress}</span> : <Download size={13} aria-hidden="true" />}
    />
  ) : (
    <Button
      data-testid="download-project"
      type="button"
      variant="secondary"
      size="lg"
      disabled={busy}
      onClick={() => void download()}
      icon={<Archive size={14} aria-hidden="true" />}
    >
      <span>{progress ?? label}</span>
    </Button>
  );
}
