import React from 'react';
import type { NodeProps } from '@xyflow/react';
import { Scissors } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { NodeFrame } from './NodeFrame';

export const EditorNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const canvas = useAppStore((s) => s.getActiveCanvas());
  const stitchCanvas = useAppStore((s) => s.stitchCanvas);
  const isZh = locale === 'zh-CN';

  const isRunning = nodeData.status === 'running' || nodeData.status === 'queued';

  const upstreamIds = new Set(
    (canvas?.edges ?? []).filter((e) => e.target === id).map((e) => e.source),
  );
  const upstreamNodes = (canvas?.nodes ?? []).filter((n) => upstreamIds.has(n.id));
  const clipAssets = upstreamNodes
    .filter((n) => n.type === 'video')
    .flatMap((n) => n.data.outputAssets ?? []);
  const audioAssets = upstreamNodes
    .filter((n) => n.type === 'audio')
    .flatMap((n) => n.data.outputAssets ?? []);

  const finalAsset = nodeData.outputAssets?.[0];
  const finalUrl = finalAsset
    ? finalAsset.url || (activeProjectId ? api.getAssetFileUrl(activeProjectId, finalAsset.relativePath) : '')
    : '';

  return (
    <NodeFrame id={id} nodeType="editor" data={nodeData} selected={selected} wide>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span className="otv-badge">
          {clipAssets.length} {isZh ? '个视频片段' : 'video clips'}
        </span>
        <span className="otv-badge">
          {audioAssets.length} {isZh ? '条音轨' : 'audio tracks'}
        </span>
      </div>

      {finalUrl && (
        <div className="otv-node-media nodrag">
          <video src={finalUrl} controls playsInline preload="metadata" />
        </div>
      )}

      <Button
        type="button"
        variant="primary"
        size="md"
        className="nodrag w-full"
        loading={isRunning}
        icon={<Scissors size={14} aria-hidden="true" />}
        onClick={() =>
          void stitchCanvas({
            nodeId: id,
            clipPaths: clipAssets.map((a) => a.relativePath),
            audioPaths: audioAssets.map((a) => a.relativePath),
            aspectRatio: nodeData.aspectRatio ?? '9:16',
          })
        }
      >
        <span>{isZh ? 'FFmpeg 合并导出成片' : 'FFmpeg Stitch & Export MP4'}</span>
      </Button>
    </NodeFrame>
  );
};
