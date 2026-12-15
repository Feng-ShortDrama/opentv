import React, { useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import { Plus, Users } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import type { CanvasNodeData, ScriptShot } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { NodeFrame } from './NodeFrame';

export const ScriptNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const project = useAppStore((s) => s.getActiveProject());
  const updateNode = useAppStore((s) => s.updateNode);
  const extractEntities = useAppStore((s) => s.extractEntities);
  const [extracting, setExtracting] = useState(false);
  const isZh = locale === 'zh-CN';

  const shots = nodeData.scriptShots ?? [];
  const entities = project?.entities ?? [];

  const handleExtract = async () => {
    const sourceText =
      nodeData.prompt?.trim() ||
      nodeData.outputText?.trim() ||
      shots.map((s) => `${s.title}: ${s.visualPrompt || s.scene} ${s.dialogue ?? ''}`).join('\n');
    if (!sourceText.trim() || extracting) return;
    setExtracting(true);
    try {
      await extractEntities({ text: sourceText, createCharacterNodes: true });
    } finally {
      setExtracting(false);
    }
  };

  const addShot = () => {
    const nextIndex = shots.length + 1;
    const newShot: ScriptShot = {
      id: `shot-${Date.now().toString(36)}`,
      index: nextIndex,
      title: isZh ? `镜头 ${nextIndex}` : `Shot ${nextIndex}`,
      scene: isZh ? '霓虹雨夜街头' : 'Neon street at night',
      camera: 'Medium Close-Up',
      visualPrompt: '',
      dialogue: '',
      durationSec: 5,
    };
    updateNode(id, { scriptShots: [...shots, newShot] });
  };

  return (
    <NodeFrame id={id} nodeType="script" data={nodeData} selected={selected} wide>
      {shots.length > 0 ? (
        <div className="nodrag nowheel" style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 210, overflowY: 'auto' }}>
          {shots.map((shot) => (
            <div key={shot.id} className="otv-shot-mini">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={`#${shot.index} ${shot.title}`}
                >
                  #{shot.index} {shot.title}
                </span>
                <span className="otv-subtle" style={{ fontSize: 10.5 }}>
                  {shot.camera ?? 'Shot'} · {shot.durationSec}s
                </span>
              </div>
              <span className="otv-muted" style={{ fontSize: 11 }}>
                {shot.visualPrompt || shot.scene}
              </span>
              {shot.dialogue && (
                <span className="otv-subtle" style={{ fontSize: 11 }}>
                  “{shot.dialogue}”
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <textarea
          className="otv-textarea nodrag nowheel"
          rows={3}
          value={nodeData.prompt ?? ''}
          onChange={(e) => updateNode(id, { prompt: e.target.value })}
          placeholder={isZh ? '输入剧本台词或分镜描述...' : 'Enter script or shotlist description...'}
          style={{ fontSize: 12, padding: '8px 10px' }}
        />
      )}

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
        <Button type="button" variant="secondary" size="md" className="nodrag" onClick={addShot} style={{ flex: '1 1 0' }}>
          <Plus size={13} aria-hidden="true" />
          <span>{isZh ? `添加分镜 (${shots.length})` : `Add Shot (${shots.length})`}</span>
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="md"
          className="nodrag"
          loading={extracting}
          onClick={() => void handleExtract()}
          style={{ flex: '1 1 0' }}
        >
          {!extracting && <Users size={13} aria-hidden="true" />}
          <span>{isZh ? '提取角色与场景' : 'Extract Entities'}</span>
        </Button>
      </div>
    </NodeFrame>
  );
};
