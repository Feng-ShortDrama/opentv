import React, { useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import RiAddLine from 'open-design-ui/icons/add-line';
import RiArrowRightSLine from 'open-design-ui/icons/arrow-right-s-line';
import RiClapperboardLine from 'open-design-ui/icons/clapperboard-line';
import RiGroupLine from 'open-design-ui/icons/group-line';
import RiSparkling2Line from 'open-design-ui/icons/sparkling-2-line';
import { Button } from 'open-design-ui/button';
import type { CanvasNodeData, ScriptShot } from '@shared/types';
import { getMaterialCategoryIcon } from '@/components/common/MaterialVisualPreview';
import { useAppStore } from '@/store/useAppStore';
import '../dock-semantics.css';
import { NodeFrame } from './NodeFrame';

const STARTER_SCRIPT_ZH =
  '雨夜霓虹街头，侦探林夜撑伞回头看向暗巷深处，女黑客苏晚手握全息终端低声警告：“只有三分钟，数据马上销毁。”';
const STARTER_SCRIPT_EN =
  'On a neon-lit rainy street, Detective Lin Ye turns toward a dark alley as hacker Su Wan holds a glowing holo-pad: "Three minutes before the data wipes."';

export const ScriptNode: React.FC<NodeProps> = ({ id, data, selected }) => {
  const nodeData = data as CanvasNodeData;
  const locale = useAppStore((s) => s.locale);
  const project = useAppStore((s) => s.getActiveProject());
  const updateNode = useAppStore((s) => s.updateNode);
  const runNode = useAppStore((s) => s.runNode);
  const selectNode = useAppStore((s) => s.selectNode);
  const extractEntities = useAppStore((s) => s.extractEntities);
  const [extracting, setExtracting] = useState(false);
  const isZh = locale === 'zh-CN';

  const shots = nodeData.scriptShots ?? [];
  const entities = project?.entities ?? [];

  const handleExtract = async (overrideText?: string) => {
    const sourceText =
      overrideText?.trim() ||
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

  const handleGenerateShotsFromScript = () => {
    const existing = nodeData.prompt?.trim();
    if (!existing) {
      const starter = isZh ? STARTER_SCRIPT_ZH : STARTER_SCRIPT_EN;
      updateNode(id, { prompt: starter });
      selectNode(id);
      return;
    }
    void runNode(id);
  };

  const handleQuickExtract = () => {
    const existing = nodeData.prompt?.trim() || nodeData.outputText?.trim();
    if (!existing) {
      const starter = isZh ? STARTER_SCRIPT_ZH : STARTER_SCRIPT_EN;
      updateNode(id, { prompt: starter });
      void handleExtract(starter);
      return;
    }
    void handleExtract(existing);
  };

  return (
    <NodeFrame
      id={id}
      nodeType="script"
      data={nodeData}
      selected={selected}
      wide
      eyebrowRight={shots.length > 0 ? (isZh ? `${shots.length} 镜` : `${shots.length} shots`) : undefined}
    >
      {shots.length > 0 ? (
        <div className="nodrag nowheel" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-6)', maxHeight: 224, overflowY: 'auto' }}>
          {shots.map((shot) => (
            <div key={shot.id} className="otv-shot-mini">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--od-space-6)', minWidth: 0 }}>
                <span
                  style={{
                    fontSize: 'var(--od-text-xs)',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={`#${shot.index} ${shot.title}`}
                >
                  #{shot.index} {shot.title}
                </span>
                <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)', flexShrink: 0 }}>
                  {shot.durationSec}s
                </span>
              </div>
              <span className="otv-muted" style={{ fontSize: 'var(--od-text-xs)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {shot.scene || shot.visualPrompt}
              </span>
              {shot.dialogue && (
                <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
                  “{shot.dialogue}”
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="otv-script-empty-header">
            <span className="otv-empty-icon-badge otv-empty-icon-badge--script" aria-hidden="true">
              <RiClapperboardLine size={16} />
            </span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--od-space-2)', minWidth: 0 }}>
              <span className="otv-empty-title">
                {isZh ? '剧本与分镜拆解' : 'Script & Shotlist'}
              </span>
              <span className="otv-subtle" style={{ fontSize: 'var(--od-text-xs)' }}>
                {isZh ? '输入故事梗概或点击下方快速开始' : 'Write premise or choose an action below'}
              </span>
            </div>
          </div>

          <textarea
            className="otv-node-clean-textarea nodrag nowheel"
            rows={3}
            value={nodeData.prompt ?? ''}
            onChange={(e) => updateNode(id, { prompt: e.target.value })}
            placeholder={isZh ? '输入剧本台词或分镜描述…' : 'Enter script or shotlist description…'}
          />

          <div className="otv-empty-try-list nodrag">
            <Button
              type="button"
              variant="plain"
              size="xs"
              className="otv-empty-try-row"
              onClick={(e) => {
                e.stopPropagation();
                handleGenerateShotsFromScript();
              }}
            >
              <RiSparkling2Line size={13} aria-hidden="true" />
              <span className="otv-empty-try-label">
                {isZh ? '剧本生成分镜' : 'Generate Shots from Script'}
              </span>
              <RiArrowRightSLine size={12} className="otv-empty-try-arrow" aria-hidden="true" />
            </Button>

            <Button
              type="button"
              variant="plain"
              size="xs"
              className="otv-empty-try-row"
              onClick={(e) => {
                e.stopPropagation();
                addShot();
              }}
            >
              <RiAddLine size={13} aria-hidden="true" />
              <span className="otv-empty-try-label">
                {isZh ? '手动添加分镜' : 'Add Shot Manually'}
              </span>
              <RiArrowRightSLine size={12} className="otv-empty-try-arrow" aria-hidden="true" />
            </Button>

            <Button
              type="button"
              variant="plain"
              size="xs"
              className="otv-empty-try-row"
              loading={extracting}
              onClick={(e) => {
                e.stopPropagation();
                handleQuickExtract();
              }}
            >
              {!extracting && getMaterialCategoryIcon('character', 13)}
              <span className="otv-empty-try-label">
                {isZh ? '提取角色设定' : 'Extract Character Sheet'}
              </span>
              <RiArrowRightSLine size={12} className="otv-empty-try-arrow" aria-hidden="true" />
            </Button>
          </div>
        </>
      )}

      {entities.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--od-space-4)', flexWrap: 'wrap' }}>
          {entities.slice(0, 6).map((ent) => (
            <span
              key={ent.id}
              className="otv-node-entity-tag"
              title={ent.description}
            >
              {ent.name}
            </span>
          ))}
        </div>
      )}

      {shots.length > 0 && (
        <div className="otv-node-footer-actions nodrag">
          <Button type="button" variant="secondary" size="sm" onClick={addShot} style={{ flex: '1 1 0', height: 32 }}>
            <RiAddLine size={12} aria-hidden="true" />
            <span>{isZh ? `添加分镜 (${shots.length})` : `Add Shot (${shots.length})`}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={extracting}
            style={{ flex: '0 0 auto', height: 32 }}
            onClick={() => void handleExtract()}
          >
            {!extracting && <RiGroupLine size={12} aria-hidden="true" />}
            <span>{isZh ? '提取角色' : 'Entities'}</span>
          </Button>
        </div>
      )}
    </NodeFrame>
  );
};
