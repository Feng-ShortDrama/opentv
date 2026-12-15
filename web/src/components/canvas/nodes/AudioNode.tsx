import React from 'react';
import type { NodeProps } from '@xyflow/react';
import { Music } from 'lucide-react';
import type { CanvasNodeData } from '@shared/types';
import { api } from '@/api/client';
import { useAppStore } from '@/store/useAppStore';
import { NodeFrame } from './NodeFrame';

export const AudioNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const selectNode = useAppStore((s) => s.selectNode);
  const isZh = locale === 'zh-CN';

  const output = nodeData.outputAssets?.[0];
  const audioUrl = output
    ? output.url || (activeProjectId ? api.getAssetFileUrl(activeProjectId, output.relativePath) : '')
    : '';

  const focusPrompt = () => {
    selectNode(id);
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('opentv:focus-dock-prompt', { detail: { nodeId: id } }));
    }, 30);
  };

  const modeLabel =
    nodeData.mode === 'text-to-music'
      ? isZh
        ? '背景音乐 BGM'
        : 'Music BGM'
      : nodeData.mode === 'text-to-sfx'
        ? isZh
          ? '场景音效 SFX'
          : 'Sound FX'
        : isZh
          ? '角色配音 TTS'
          : 'Voiceover TTS';

  return (
    <NodeFrame id={id} nodeType="audio" data={nodeData} selected={selected}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <span className="otv-badge otv-badge-accent">{modeLabel}</span>
        {nodeData.voiceId && <span className="otv-subtle" style={{ fontSize: 11 }}>{nodeData.voiceId}</span>}
      </div>

      {audioUrl ? (
        <div className="nodrag" style={{ width: '100%' }}>
          <audio src={audioUrl} controls preload="metadata" style={{ width: '100%', height: 34 }} />
        </div>
      ) : (
        <div
          className="otv-node-placeholder"
          style={{ padding: '10px' }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            focusPrompt();
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {[10, 18, 12, 22, 14, 19, 11, 16].map((h, idx) => (
              <span
                key={idx}
                style={{
                  width: 3,
                  height: h,
                  borderRadius: 2,
                  background: 'var(--otv-accent-text)',
                  opacity: 0.45,
                }}
              />
            ))}
            <Music size={14} className="otv-subtle" style={{ marginLeft: 4 }} />
          </div>
          <div className="otv-muted" style={{ fontSize: 11.5 }}>
            {nodeData.dialogueText || nodeData.prompt || (isZh ? '双击输入台词或音效描述' : 'Double-click to write audio prompt')}
          </div>
        </div>
      )}
    </NodeFrame>
  );
};
