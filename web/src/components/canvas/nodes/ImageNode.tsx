import React from 'react';
import type { NodeProps } from '@xyflow/react';
import { Image as ImageIcon, Sparkles, Wand2 } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { NodeFrame } from './NodeFrame';

export const ImageNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const updateNode = useAppStore((s) => s.updateNode);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const imgUrl = output
    ? output.url || (activeProjectId ? api.getAssetFileUrl(activeProjectId, output.relativePath) : '')
    : '';

  return (
    <NodeFrame id={id} nodeType="image" data={nodeData} selected={selected}>
      {imgUrl ? (
        <div className="otv-node-media">
          <img src={imgUrl} alt={nodeData.label} />
        </div>
      ) : (
        <div className="otv-node-placeholder">
          <ImageIcon size={22} className="otv-subtle" />
          <div className="otv-muted" style={{ fontSize: 11.5, lineHeight: 1.4 }}>
            {nodeData.prompt
              ? nodeData.prompt.slice(0, 90) + (nodeData.prompt.length > 90 ? '...' : '')
              : isZh
                ? '选中后在下方输入提示词生成图片'
                : 'Select node and enter prompt below'}
          </div>
          <div className="otv-node-quick-btns nodrag">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="rounded-full"
              icon={<Sparkles size={11} aria-hidden="true" />}
              onClick={() => {
                updateNode(id, { mode: 'image-to-image' });
                selectNode(id);
              }}
            >
              <span>{isZh ? '图生图' : 'Img2Img'}</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="rounded-full"
              icon={<Wand2 size={11} aria-hidden="true" />}
              onClick={() => {
                updateNode(id, {
                  mode: 'image-to-image',
                  model: 'google/nano-banana-3/edit',
                  resolution: '2k',
                });
                selectNode(id);
              }}
            >
              <span>{isZh ? '图片高清' : 'HD Upscale'}</span>
            </Button>
          </div>
        </div>
      )}

      {nodeData.model && (
        <div className="otv-subtle" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {nodeData.model}
        </div>
      )}
    </NodeFrame>
  );
};
