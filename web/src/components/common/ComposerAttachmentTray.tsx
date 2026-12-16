import { useState } from 'react';
import {
  Box,
  File,
  FileArchive,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  X,
} from 'lucide-react';
import type { AssetKind } from '@shared/types';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import {
  formatFileSize,
  getFileVisualKind,
  middleTruncateFilename,
} from '@/utils/composerFiles';

export interface ComposerAttachmentItem {
  id: string;
  name: string;
  kind?: AssetKind;
  mimeType?: string;
  sizeBytes?: number;
  previewUrl?: string;
}

export function FileKindIcon({
  name,
  mimeType,
  kind,
  size = 13,
}: {
  name: string;
  mimeType?: string;
  kind?: AssetKind;
  size?: number;
}) {
  const visual = getFileVisualKind(name, mimeType, kind);
  switch (visual) {
    case 'image':
      return <ImageIcon size={size} aria-hidden="true" />;
    case 'video':
      return <Film size={size} aria-hidden="true" />;
    case 'audio':
      return <Music size={size} aria-hidden="true" />;
    case 'code':
      return <FileCode2 size={size} aria-hidden="true" />;
    case 'document':
      return <FileText size={size} aria-hidden="true" />;
    case 'archive':
      return <FileArchive size={size} aria-hidden="true" />;
    case 'model3d':
      return <Box size={size} aria-hidden="true" />;
    default:
      return <File size={size} aria-hidden="true" />;
  }
}

function AttachmentThumb({ item }: { item: ComposerAttachmentItem }) {
  const [failed, setFailed] = useState(false);
  const visual = getFileVisualKind(item.name, item.mimeType, item.kind);
  if (visual === 'image' && item.previewUrl && !failed) {
    return (
      <img
        src={item.previewUrl}
        alt=""
        className="otv-att-chip-thumb"
        draggable={false}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className="otv-att-chip-icon" aria-hidden="true">
      <FileKindIcon name={item.name} mimeType={item.mimeType} kind={item.kind} size={13} />
    </span>
  );
}

export interface ComposerAttachmentTrayProps {
  items: readonly ComposerAttachmentItem[];
  uploading?: boolean;
  readOnly?: boolean;
  isZh?: boolean;
  compact?: boolean;
  onPreview?: (item: ComposerAttachmentItem) => void;
  onRemove?: (id: string) => void;
  onClear?: () => void;
}

export function ComposerAttachmentTray({
  items,
  uploading = false,
  readOnly = false,
  isZh = true,
  compact = false,
  onPreview,
  onRemove,
  onClear,
}: ComposerAttachmentTrayProps) {
  if (!items.length && !uploading) return null;

  return (
    <div
      className={`otv-att-tray ${compact ? 'is-compact' : ''} ${readOnly ? 'is-readonly' : ''}`}
      role="list"
      aria-label={isZh ? '已附加文件' : 'Attached files'}
    >
      {items.map((item) => {
        const sizeLabel = formatFileSize(item.sizeBytes);
        const tooltip = sizeLabel ? `${item.name} · ${sizeLabel}` : item.name;
        const label = middleTruncateFilename(item.name, compact ? 22 : 28);
        return (
          <div key={item.id} className="otv-att-chip" role="listitem" title={tooltip}>
            {onPreview ? (
              <Button
                variant="plain"
                type="button"
                className="otv-att-chip-main"
                onClick={() => onPreview(item)}
              >
                <AttachmentThumb item={item} />
                <span className="otv-att-chip-name">{label}</span>
              </Button>
            ) : (
              <span className="otv-att-chip-main">
                <AttachmentThumb item={item} />
                <span className="otv-att-chip-name">{label}</span>
              </span>
            )}
            {!readOnly && onRemove && (
              <IconButton
                variant="plain"
                type="button"
                className="otv-att-chip-remove"
                aria-label={isZh ? `移除 ${item.name}` : `Remove ${item.name}`}
                onClick={() => onRemove(item.id)}
                icon={<X size={11} />}
              />
            )}
          </div>
        );
      })}
      {uploading && (
        <div className="otv-att-chip is-uploading" role="status">
          <Loader2 size={12} className="otv-spin" aria-hidden="true" />
          <span className="otv-att-chip-name">{isZh ? '正在上传…' : 'Uploading…'}</span>
        </div>
      )}
      {!readOnly && onClear && items.length > 1 && (
        <Button
          variant="plain"
          type="button"
          className="otv-att-clear-btn"
          onClick={onClear}
        >
          {isZh ? '清空' : 'Clear'}
        </Button>
      )}
    </div>
  );
}
