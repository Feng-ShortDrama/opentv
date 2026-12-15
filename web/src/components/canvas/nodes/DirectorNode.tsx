import React, { useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import { Sparkles, Users } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import type { CanvasNodeData } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { NodeFrame } from './NodeFrame';

export const DirectorNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const project = useAppStore((s) => s.getActiveProject());
  const runNode = useAppStore((s) => s.runNode);
  const updateNode = useAppStore((s) => s.updateNode);
  const extractEntities = useAppStore((s) => s.extractEntities);
  const [extracting, setExtracting] = useState(false);
  const isZh = locale === 'zh-CN';

  const isRunning = nodeData.status === 'running' || nodeData.status === 'queued';
  const shotCount = nodeData.scriptShots?.length ?? 0;
  const entities = project?.entities ?? [];

  const handleExtract = async () => {
    const sourceText = nodeData.prompt?.trim() || nodeData.outputText?.trim() || '';
    if (!sourceText || extracting) return;
    setExtracting(true);
    try {
      await extractEntities({ text: sourceText, createCharacterNodes: true });
    } finally {
      setExtracting(false);
    }
  };

  return (
    <NodeFrame id={id} nodeType="director" data={nodeData} selected={selected} wide>
      <textarea
        className="otv-textarea nodrag nowheel"
        rows={3}
        value={nodeData.prompt ?? ''}
        onChange={(e) => updateNode(id, { prompt: e.target.value })}
        placeholder={
          isZh
            ? '输入故事梗概或导演指令（如：生成 3 个赛博雨夜分镜并连接 H3 视频节点）...'
            : 'Enter director brief to decompose shots and auto-wire workflow...'
        }
        style={{ fontSize: 12, padding: '8px 10px' }}
      />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <label className="nodrag" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={nodeData.autoCreateWorkflow !== false}
            onChange={(e) => updateNode(id, { autoCreateWorkflow: e.target.checked })}
          />
          <span className="otv-muted">{isZh ? '自动生成下游分镜节点流' : 'Auto-create downstream DAG'}</span>
        </label>
        {shotCount > 0 && <span className="otv-badge otv-badge-accent">{shotCount} {isZh ? '镜' : 'shots'}</span>}
      </div>

      {entities.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {entities.slice(0, 6).map((ent) => (
            <span
              key={ent.id}
              className={`otv-badge ${ent.kind === 'character' ? 'otv-badge-accent' : 'otv-badge-cyan'}`}
              title={ent.description}
            >
              {ent.name}
              {ent.voiceId ? ` · ${ent.voiceId}` : ''}
            </span>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 6 }}>
        <Button
          type="button"
          variant="primary"
          size="md"
          className="nodrag"
          loading={isRunning}
          onClick={() => void runNode(id, { autoCreateWorkflow: nodeData.autoCreateWorkflow !== false })}
          style={{ flex: '1 1 0' }}
        >
          {!isRunning && <Sparkles size={14} aria-hidden="true" />}
          <span>{isZh ? '拆解分镜工作流' : 'Build Workflow'}</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="md"
          className="nodrag"
          loading={extracting}
          disabled={!nodeData.prompt?.trim()}
          onClick={() => void handleExtract()}
          title={isZh ? '从剧本提取角色三视图与场景设定' : 'Extract characters & scenes'}
        >
          {!extracting && <Users size={13} aria-hidden="true" />}
          <span>{isZh ? '提取角色与场景' : 'Entities'}</span>
        </Button>
      </div>
    </NodeFrame>
  );
};
