import { useState } from 'react';
import { Button } from 'open-design-ui/button';
import { Divider } from 'open-design-ui/divider';
import { IconButton } from 'open-design-ui/icon-button';
import RiAddLine from 'open-design-ui/icons/add-line';
import RiArrowGoBackLine from 'open-design-ui/icons/arrow-go-back-line';
import RiDeleteBinLine from 'open-design-ui/icons/delete-bin-line';
import RiFileCopyLine from 'open-design-ui/icons/file-copy-line';
import RiPlayLine from 'open-design-ui/icons/play-line';
import RiVideoAddLine from 'open-design-ui/icons/video-add-line';
import { getIncomingParentNodeIds, getStoryNodeProductionStage, resolveBranchInteraction } from '@shared/interactive-engine';
import type {
  BranchInteractionMode, InteractiveStoryDocument, MediaSwapReport, StoryBranchInteraction, StoryCharacterActor,
  StoryChoice, StoryChoiceZone, StoryConditionGroup, StoryEffect,
  StoryMediaSnapshot, StoryNode, StoryNodeGenerateRequest, StoryTimedEvent, StoryVariableDef, ValidationIssueCode, ValidationReport,
} from '@shared/interactive-types';
import type { AssetItem } from '@shared/types';
import { api } from '@/api/client';
import { storyMediaUrl } from '@/api/interactive';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { modelOption, useProductionModels } from '@/components/remake/ProductionSettings';
import './interactive.css';

export interface StoryNodeInspectorProps {
  story: InteractiveStoryDocument;
  node: StoryNode | null;
  validation: ValidationReport | null;
  projectAssets: AssetItem[];
  lastSwapReport?: MediaSwapReport | null;
  onChangeStory: (next: InteractiveStoryDocument) => void;
  onSwapMedia: (nodeId: string, media: StoryMediaSnapshot) => Promise<void>;
  onRevertMedia: (nodeId: string) => Promise<void>;
  onFixTiming: (nodeId: string) => Promise<void>;
  initialTab?: 'basic' | 'media' | 'choices' | 'events';
  generating?: boolean;
  onGenerateNodeMedia?: (req: StoryNodeGenerateRequest) => Promise<void>;
  onLinkNodeToCanvas?: (nodeId: string, nodeType?: 'image' | 'video') => Promise<void>;
  onSyncNodeFromCanvas?: (nodeId: string) => Promise<void>;
  onRenderNodeVideo?: (nodeId: string) => Promise<void>;
  onPlayFromNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onDuplicateNode: (nodeId: string) => void;
  locale: 'zh-CN' | 'en-US';
}

type Fields = { story: InteractiveStoryDocument; zh: boolean };
type Editor = Fields & { node: StoryNode; update: (patch: Partial<StoryNode>) => void };

export const englishIssues: Record<ValidationIssueCode, string> = {
  missing_entry: 'Choose an entry scene.',
  dangling_target: 'Connect this route to an existing scene.',
  dead_end: 'Add an exit or mark this scene as an ending.',
  unreachable_ending: 'Check the choices and conditions leading to this ending.',
  unreachable_node: 'Check the incoming routes and conditions.',
  unsatisfiable_condition: 'Check variable limits, effects and branch order.',
  missing_media: 'Bind a video, image or storyboard.',
  unconfirmed_placeholder: 'Confirm the placeholder or replace the media.',
  timing_out_of_bounds: 'Move the trigger inside the clip.',
  illegal_cycle: 'Break the loop. Use retries for QTE challenges.',
  invalid_interaction: 'Check the interaction settings and choice positions.',
};

export function StoryText({ label, value, change, multiline, testId }: {
  label: string; value?: string; change: (text: string) => void; multiline?: boolean; testId?: string;
}) {
  return <label className="otv-ig-field">{label}
    {multiline ? <textarea data-testid={testId} rows={3} value={value ?? ''} onChange={event => change(event.target.value)} />
      : <input data-testid={testId} value={value ?? ''} onChange={event => change(event.target.value)} />}
  </label>;
}

export function StoryNumber({ label, value, change, min, max, step = 'any', clear }: {
  label: string; value?: number; change: (next: number) => void; min?: number; max?: number;
  step?: number | 'any'; clear?: () => void;
}) {
  const [draft, setDraft] = useState<string>();
  return <label className="otv-ig-field">{label}
    <input type="number" min={min} max={max} step={step} value={draft ?? value ?? ''}
      onBlur={() => setDraft(undefined)} onChange={event => {
        const input = event.currentTarget;
        setDraft(!input.value || input.validity.rangeUnderflow ? input.value : undefined);
        if (!input.value) {
          clear?.();
          return;
        }
        const number = step === 1 ? Math.round(input.valueAsNumber) : input.valueAsNumber;
        if (Number.isFinite(number)) change(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number)));
      }} />
  </label>;
}

function Select<Value extends string>({ label, value, options, change, testId }: {
  label: string; value: Value; options: Partial<Record<Value, string>>; change: (next: Value) => void; testId?: string;
}) {
  const items: SelectDropdownOption[] = Object.keys(options).map(key => ({
    value: key,
    label: options[key as Value] ?? key,
  }));
  return <div className="otv-ig-field">
    <span>{label}</span>
    <SelectDropdown
      testId={testId}
      variant="outline"
      size="sm"
      ariaLabel={label}
      value={value}
      options={items}
      style={{ width: '100%' }}
      menuStyle={{ maxWidth: 280 }}
      onValueChange={next => change(next as Value)}
    />
  </div>;
}

function Target({ story, zh, value, change, label }: Fields & {
  value?: string | null; change: (id: string | null) => void; label?: string;
}) {
  const text = label ?? (zh ? '跳转到' : 'Target');
  const options: SelectDropdownOption[] = [
    { value: '', label: zh ? '未设置' : 'None' },
    ...(value && !story.nodes.some(node => node.id === value)
      ? [{ value, label: zh ? '目标已丢失' : 'Missing target', disabled: true }]
      : []),
    ...story.nodes.map(node => ({ value: node.id, label: `${node.code} · ${node.title}` })),
  ];
  return <div className="otv-ig-field">
    <span>{text}</span>
    <SelectDropdown
      variant="outline"
      size="sm"
      ariaLabel={text}
      value={value ?? ''}
      options={options}
      style={{ width: '100%' }}
      menuStyle={{ maxWidth: 300 }}
      onValueChange={next => change(next || null)}
    />
  </div>;
}

export function RemoveItem({ label, remove, disabled }: { label: string; remove: () => void; disabled?: boolean }) {
  return <IconButton variant="ghost" size="xs" aria-label={label} title={label} icon={<RiDeleteBinLine />}
    disabled={disabled} onClick={remove} />;
}

function VariableInput({ story, zh, id, change }: Fields & { id: string; change: (variable: StoryVariableDef) => void }) {
  const text = zh ? '属性' : 'Stat';
  const options: SelectDropdownOption[] = [
    ...(!story.variables.some(item => item.id === id)
      ? [{ value: id, label: zh ? '属性已丢失' : 'Missing stat', disabled: true }]
      : []),
    ...story.variables.map(item => ({ value: item.id, label: item.name })),
  ];
  return <div className="otv-ig-field">
    <span>{text}</span>
    <SelectDropdown
      variant="outline"
      size="sm"
      ariaLabel={text}
      value={id}
      options={options}
      style={{ width: '100%' }}
      menuStyle={{ maxWidth: 260 }}
      onValueChange={nextId => {
        const found = story.variables.find(item => item.id === nextId);
        if (found) change(found);
      }}
    />
  </div>;
}

function ValueInput({ zh, flag, value, change }: {
  zh: boolean; flag: boolean; value?: number | boolean; change: (value: number | boolean) => void;
}) {
  const label = zh ? '值' : 'Value';
  return flag ? <Select label={label} value={value ? 'yes' : 'no'} options={{ yes: zh ? '是' : 'Yes', no: zh ? '否' : 'No' }}
    change={next => change(next === 'yes')} /> : <StoryNumber label={label} value={Number(value ?? 0)} change={change} />;
}

function Conditions({ story, zh, group, change }: Fields & {
  group?: StoryConditionGroup; change: (next?: StoryConditionGroup) => void;
}) {
  const clauses = group?.clauses ?? [];
  const mode = group?.mode ?? 'all';
  const first = story.variables[0];
  return <div className="otv-ig-stack">
    {clauses.length > 1 && <Select label={zh ? '满足条件' : 'Match'} value={mode}
      options={{ all: zh ? '全部' : 'All', any: zh ? '任一' : 'Any' }} change={next => change({ mode: next, clauses })} />}
    {clauses.map((clause, index) => {
      const flag = story.variables.find(item => item.id === clause.variableId)?.type === 'boolean';
      const update = (patch: Partial<typeof clause>) => change({ mode, clauses: clauses.with(index, { ...clause, ...patch }) });
      const comparisons = { eq: '=', neq: '≠', gt: '>', gte: '≥', lt: '<', lte: '≤' };
      return <div className="otv-ig-rule" key={index}>
        <VariableInput story={story} zh={zh} id={clause.variableId}
          change={variable => update({ variableId: variable.id, op: 'eq', value: variable.initialValue })} />
        <Select label={zh ? '比较' : 'Compare'} value={clause.op}
          options={flag ? { eq: '=', neq: '≠' } : comparisons} change={op => update({ op })} />
        <ValueInput zh={zh} flag={flag} value={clause.value} change={value => update({ value })} />
        <RemoveItem label={zh ? '删除条件' : 'Remove condition'}
          remove={() => change(clauses.length > 1 ? { mode, clauses: clauses.toSpliced(index, 1) } : undefined)} />
      </div>;
    })}
    <Button size="xs" variant="secondary" icon={<RiAddLine />} disabled={!first} onClick={() => change({
      mode, clauses: [...clauses, { variableId: first.id, op: 'eq', value: first.initialValue }],
    })}>{zh ? '添加条件' : 'Add condition'}</Button>
  </div>;
}

function Effects({ story, zh, effects = [], change }: Fields & {
  effects?: StoryEffect[]; change: (effects: StoryEffect[]) => void;
}) {
  const first = story.variables[0];
  return <div className="otv-ig-stack">
    {effects.map((effect, index) => {
      const flag = story.variables.find(item => item.id === effect.variableId)?.type === 'boolean';
      const update = (patch: Partial<StoryEffect>) => change(effects.with(index, { ...effect, ...patch }));
      const set = zh ? '设为' : 'Set';
      return <div className="otv-ig-rule" key={index}>
        <VariableInput story={story} zh={zh} id={effect.variableId}
          change={variable => update({ variableId: variable.id, op: 'set', value: variable.initialValue })} />
        <Select label={zh ? '操作' : 'Action'} value={effect.op}
          options={flag ? { set, toggle: zh ? '反转' : 'Toggle' } : { set, add: '+', sub: '−' }}
          change={op => update({ op, value: op === 'toggle' ? undefined : effect.value ?? (flag ? true : 1) })} />
        {effect.op !== 'toggle' && <ValueInput zh={zh} flag={flag} value={effect.value} change={value => update({ value })} />}
        <RemoveItem label={zh ? '删除效果' : 'Remove effect'} remove={() => change(effects.toSpliced(index, 1))} />
      </div>;
    })}
    <Button size="xs" variant="secondary" icon={<RiAddLine />} disabled={!first}
      onClick={() => change([...effects, { variableId: first.id, op: 'set', value: first.initialValue }])}>
      {zh ? '添加数值变化' : 'Add effect'}
    </Button>
  </div>;
}

type Point = Pick<StoryChoiceZone, 'xPct' | 'yPct'>;

function Coordinates({ point, change }: { point: Point; change: (point: Point) => void }) {
  return <>
    <StoryNumber label="X (%)" min={0} max={100} value={point.xPct} change={xPct => change({ ...point, xPct })} />
    <StoryNumber label="Y (%)" min={0} max={100} value={point.yPct} change={yPct => change({ ...point, yPct })} />
  </>;
}

function BranchEditor({ story, node, zh, branch, change }: Fields & {
  node: StoryNode; branch: ReturnType<typeof resolveBranchInteraction>;
  change: (patch: Partial<StoryBranchInteraction>) => void;
}) {
  const [selected, select] = useState<string | null>(node.choices[0].id);
  const { mode, dropTarget, actor, zones } = branch;
  function distribute() {
    const defaults = resolveBranchInteraction(story, { ...node, branchInteraction: undefined });
    change({ zones: defaults.zones.map(({ xPct, yPct }, index) => ({ ...zones[index], xPct, yPct })) });
  }
  const walk = mode === 'character_walk';
  const extra = walk ? { xPct: actor.startX, yPct: actor.startY } : mode === 'prop_drag' ? dropTarget : null;
  const active = selected === null && extra ? null : zones.find(zone => zone.choiceId === selected)?.choiceId ?? zones[0].choiceId;
  const editActor = (patch: Partial<StoryCharacterActor>) => change({ actor: { ...actor, ...patch } });
  const moveExtra = ({ xPct, yPct }: Point) => walk ? editActor({ startX: xPct, startY: yPct })
    : change({ dropTarget: { ...dropTarget, xPct, yPct } });
  const { media } = node;
  const poster = storyMediaUrl(story.projectId, media.posterPath, media.posterUrl);
  const src = storyMediaUrl(story.projectId, media.assetPath, media.url);
  const backdrop = poster || (media.kind !== 'video' && src);
  const frame = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' } as const;
  function dot(id: string | null, point: Point, label: string, text: string) {
    return <Button key={id} size="xs" variant={id === active ? 'primary' : 'secondary'} aria-pressed={id === active}
      aria-label={label} title={label} onClick={event => { event.stopPropagation(); select(id); }}
      style={{ position: 'absolute', left: `${point.xPct}%`, top: `${point.yPct}%`, transform: 'translate(-50%, -50%)',
        width: 24, height: 24, padding: 0, borderRadius: 'var(--otv-radius-pill)',
        outline: id === active ? '2px solid var(--otv-focus)' : '1px solid var(--otv-border)' }}>{text}</Button>;
  }
  return <section className="otv-ig-block">
    <strong>{zh ? '互动形式' : 'Interaction style'}</strong>
    <Select<BranchInteractionMode> label={zh ? '玩法' : 'Mode'} testId="inspector-branch-mode" value={mode}
      options={zh ? { drama_buttons: '短剧按钮', character_walk: '角色走位',
        prop_drag: '道具拖拽', scene_hotspots: '画面点选' }
        : { drama_buttons: 'Choice buttons', character_walk: 'Character walk',
          prop_drag: 'Prop drag', scene_hotspots: 'Scene hotspots' }}
      change={next => change({ mode: next,
        ...(next === 'character_walk' && { actor }), ...(next === 'prop_drag' && { dropTarget }) })} />
    {mode !== 'drama_buttons' && <>
      <StoryText label={zh ? '操作提示' : 'Prompt'} testId="inspector-branch-prompt" value={branch.promptText}
        change={promptText => change({ promptText })} />
      <small>{zh ? '选中序号，点击画面放置' : 'Select a marker, then click the frame'}</small>
      <div data-testid="inspector-branch-stage" style={{ position: 'relative', cursor: 'crosshair', margin: 'var(--od-space-12) auto',
        width: story.aspectRatio === '9:16' ? 'min(100%, 150px)' : '100%', aspectRatio: story.aspectRatio.replace(':', '/'),
        background: 'var(--otv-accent-soft)', borderRadius: 'var(--otv-radius-md)' }}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const clampPct = (raw: number) => Math.min(100, Math.max(0, Math.round(raw)));
          const point = { xPct: clampPct((event.clientX - rect.left) * 100 / rect.width),
            yPct: clampPct((event.clientY - rect.top) * 100 / rect.height) };
          if (active === null) moveExtra(point);
          else change({ zones: zones.map(zone => zone.choiceId === active ? { ...zone, ...point } : zone) });
        }}>
        {backdrop ? <img src={backdrop} alt="" draggable={false} style={frame} />
          : src && <video src={src} muted playsInline preload="metadata" style={frame} />}
        {zones.map((zone, index) => dot(zone.choiceId, zone, node.choices[index].label, String(index + 1)))}
        {extra && dot(null, extra, walk ? (zh ? '角色起点' : 'Actor start') : (zh ? '拖放目标' : 'Drop target'), walk ? 'A' : '◎')}
      </div>
      <Button size="xs" variant="outline" onClick={distribute}>
        {zh ? '自动分布点位' : 'Auto-arrange markers'}
      </Button>
      {walk && <>
        <div className="otv-ig-pair">
          <StoryText label={zh ? '角色名称' : 'Actor name'} value={actor.name} change={name => editActor({ name })} />
          <Select label={zh ? '角色造型' : 'Avatar'} value={actor.avatarStyle ?? 'umbrella_traveler'}
            options={zh ? { umbrella_traveler: '撑伞旅人', cyber_agent: '赛博特工', palace_empress: '宫廷女帝', custom: '自定义' }
              : { umbrella_traveler: 'Traveler', cyber_agent: 'Agent', palace_empress: 'Empress', custom: 'Custom' }}
            change={avatarStyle => editActor({ avatarStyle })} />
        </div>
        <StoryNumber label={zh ? '停留确认 (ms)' : 'Dwell to confirm (ms)'} min={150} max={3000} step={1}
          value={branch.confirmDwellMs} change={confirmDwellMs => change({ confirmDwellMs })} />
        <strong>{zh ? '角色起点' : 'Actor start'}</strong>
      </>}
      {mode === 'prop_drag' && <StoryText label={zh ? '拖放目标' : 'Drop target'} value={dropTarget.label}
        change={label => change({ dropTarget: { ...dropTarget, label } })} />}
      {extra && <div className="otv-ig-pair"><Coordinates point={extra} change={moveExtra} /></div>}
      <label><input type="checkbox" checked={branch.allowButtonFallback !== false}
        onChange={event => change({ allowButtonFallback: event.target.checked })} />
        {zh ? '同时显示底部选项按钮' : 'Also show choice buttons'}</label>
    </>}
  </section>;
}

function Choices({ story, node, update, zh }: Editor) {
  const trigger = node.choiceTrigger ?? { mode: 'at_end' };
  const setTimer = (patch: Partial<typeof trigger>) => update({ choiceTrigger: { ...trigger, ...patch } });
  const setCountdown = (countdownMs?: number) => setTimer(countdownMs ? { countdownMs }
    : { countdownMs: undefined, timeoutChoiceId: undefined, timeoutTargetNodeId: undefined });
  const { choices } = node;
  const branch = resolveBranchInteraction(story, node);
  const { zones } = branch;
  const spatial = branch.mode !== 'drama_buttons';
  const change = (patch: Partial<StoryBranchInteraction>) => update({
    branchInteraction: { ...node.branchInteraction, mode: branch.mode, zones, ...patch },
  });
  return <>
    <Target story={story} zh={zh} value={node.nextNodeId} change={nextNodeId => update({ nextNodeId })}
      label={zh ? '播放完跳转' : 'Next scene'} />
    <Select label={zh ? '选项出现时机' : 'Show choices'} value={trigger.mode}
      options={{ at_end: zh ? '片尾等待' : 'At end', at_time: zh ? '指定时间' : 'At time' }}
      change={mode => setTimer({ mode, triggerAtMs: mode === 'at_time' ? trigger.triggerAtMs ?? 0 : undefined })} />
    <div className="otv-ig-pair">
      {trigger.mode === 'at_time' && <StoryNumber label={zh ? '出现时间 (秒)' : 'At (s)'} min={0}
        value={trigger.triggerAtMs != null ? Number((trigger.triggerAtMs / 1000).toFixed(2)) : undefined}
        change={seconds => setTimer({ triggerAtMs: Math.max(0, Math.round(seconds * 1000)) })} />}
      <StoryNumber label={zh ? '倒计时 (秒)' : 'Timer (s)'} min={0}
        value={trigger.countdownMs != null ? Number((trigger.countdownMs / 1000).toFixed(2)) : undefined}
        change={seconds => setCountdown(Math.max(0, Math.round(seconds * 1000)))} clear={() => setCountdown()} />
    </div>
    {!!trigger.countdownMs && <>
      <Select label={zh ? '超时默认选项' : 'Timeout choice'} value={trigger.timeoutChoiceId ?? ''}
        options={{ '': zh ? '直接跳转片段' : 'Go to scene', ...Object.fromEntries(choices.map(choice => [choice.id, choice.label])) }}
        change={id => setTimer({ timeoutChoiceId: id || undefined, timeoutTargetNodeId: undefined })} />
      {!trigger.timeoutChoiceId && <Target story={story} zh={zh} value={trigger.timeoutTargetNodeId}
        label={zh ? '超时默认目标' : 'Timeout target'} change={timeoutTargetNodeId => setTimer({ timeoutTargetNodeId })} />}
    </>}
    {!!choices.length && <BranchEditor story={story} node={node} zh={zh} branch={branch} change={change} />}
    {choices.map((choice, index) => {
      const edit = (patch: Partial<StoryChoice>) => update({ choices: choices.with(index, { ...choice, ...patch }) });
      const zone = zones[index];
      const editZone = (patch: Partial<StoryChoiceZone>) => change({ zones: zones.with(index, { ...zone, ...patch }) });
      return <section key={choice.id} className="otv-ig-block">
        <header><strong>{zh ? '选项' : 'Choice'} {index + 1}</strong>
          <RemoveItem label={zh ? '删除选项' : 'Remove choice'} remove={() => update({
            choices: choices.toSpliced(index, 1),
            branchInteraction: choices.length > 1 && node.branchInteraction ? { ...node.branchInteraction, zones: zones.toSpliced(index, 1) } : undefined,
            choiceTrigger: trigger.timeoutChoiceId === choice.id ? { ...trigger, timeoutChoiceId: undefined } : node.choiceTrigger,
          })} />
        </header>
        <StoryText label={zh ? '选项文案' : 'Label'} value={choice.label} change={label => edit({ label })} />
        {spatial && <div className="otv-ig-pair">
          <Coordinates point={zone} change={editZone} />
          <Select label={zh ? '图标' : 'Icon'} value={zone.icon ?? 'flag'}
            options={zh ? { door: '门', person: '人物', key: '钥匙', cup: '杯子', weapon: '武器', signal: '信号', flag: '旗帜' }
              : { door: 'Door', person: 'Person', key: 'Key', cup: 'Cup', weapon: 'Weapon', signal: 'Signal', flag: 'Flag' }}
            change={icon => editZone({ icon })} />
          <StoryText label={zh ? '简短提示' : 'Hint'} value={zone.hint} change={hint => editZone({ hint })} />
        </div>}
        <Target story={story} zh={zh} value={choice.targetNodeId} change={targetNodeId => edit({ targetNodeId })} />
        <StoryText label={zh ? '即时反馈' : 'Feedback'} value={choice.feedbackText} change={feedbackText => edit({ feedbackText })} />
        <Conditions story={story} zh={zh} group={choice.condition} change={condition => edit({ condition })} />
        {!!choice.condition?.clauses.length && <>
          <Select label={zh ? '条件不满足时' : 'When locked'} value={choice.lockedMode ?? 'disabled'}
            options={{ hidden: zh ? '隐藏' : 'Hide', disabled: zh ? '禁用并提示' : 'Disable with hint' }}
            change={lockedMode => edit({ lockedMode })} />
          {choice.lockedMode !== 'hidden' && <StoryText label={zh ? '禁用提示' : 'Locked hint'}
            value={choice.lockedHint} change={lockedHint => edit({ lockedHint })} />}
        </>}
        <Effects story={story} zh={zh} effects={choice.effects} change={effects => edit({ effects })} />
      </section>;
    })}
    <Button size="sm" variant="outline" icon={<RiAddLine />} onClick={() => {
      const next = [...choices, { id: crypto.randomUUID(), label: `${zh ? '选项' : 'Choice'} ${choices.length + 1}`, targetNodeId: null }];
      update({ choices: next });
    }}>{zh ? '新增选项' : 'Add choice'}</Button>
  </>;
}

function eventNames(zh: boolean) {
  return zh ? { variable_adjust: '数值变化', condition_route: '自动跳转', hotspot: '画面点击', qte: '快速连点' }
    : { variable_adjust: 'Variable', condition_route: 'Auto route', hotspot: 'Hotspot', qte: 'QTE' };
}

function newEvent(kind: StoryTimedEvent['kind'], zh: boolean): StoryTimedEvent {
  const event = { id: crypto.randomUUID(), kind, triggerAtMs: 0 };
  switch (kind) {
    case 'condition_route':
      return { ...event, branches: [{ id: crypto.randomUUID(), targetNodeId: null }] };
    case 'hotspot':
      return { ...event, hotspot: { xPct: 35, yPct: 40, widthPct: 30, heightPct: 20, label: zh ? '查看' : 'Inspect' } };
    case 'qte':
      return { ...event, qte: {
        prompt: zh ? '按空格键' : 'Press Space', key: 'Space', requiredTaps: 1, windowMs: 2000,
        successTargetNodeId: null, failTargetNodeId: null,
      } };
    case 'variable_adjust':
      return { ...event, effects: [] };
  }
}

function EventFields({ story, zh, event, edit }: Fields & {
  event: StoryTimedEvent; edit: (patch: Partial<StoryTimedEvent>) => void;
}) {
  const { hotspot, qte, branches = [] } = event;
  if (event.kind === 'variable_adjust') {
    return <Effects story={story} zh={zh} effects={event.effects} change={effects => edit({ effects })} />;
  }
  if (event.kind === 'condition_route') {
    return <>
      {branches.map((branch, index) => {
        const update = (patch: Partial<typeof branch>) => edit({ branches: branches.with(index, { ...branch, ...patch }) });
        return <div key={branch.id} className="otv-ig-stack">
          <Divider />
          <header><strong>{zh ? '分支' : 'Branch'} {index + 1}</strong>
            <RemoveItem label={zh ? '删除分支' : 'Remove branch'} remove={() => edit({ branches: branches.toSpliced(index, 1) })} />
          </header>
          <StoryText label={zh ? '分支名称' : 'Branch label'} value={branch.label} change={label => update({ label })} />
          <Target story={story} zh={zh} value={branch.targetNodeId} change={targetNodeId => update({ targetNodeId })} />
          <label><input type="checkbox" checked={!!branch.isFallback} onChange={input => edit({
            branches: branches.map(item => ({ ...item, isFallback: item === branch && input.target.checked })),
          })} /> {zh ? '默认分支' : 'Default branch'}</label>
          {!branch.isFallback && <Conditions story={story} zh={zh} group={branch.condition} change={condition => update({ condition })} />}
          <Effects story={story} zh={zh} effects={branch.effects} change={effects => update({ effects })} />
        </div>;
      })}
      <Button variant="outline" size="xs" icon={<RiAddLine />} onClick={() => edit({
        branches: [...branches, { id: crypto.randomUUID(), targetNodeId: null }],
      })}>{zh ? '新增分支' : 'Add branch'}</Button>
    </>;
  }
  if (hotspot) {
    const update = (patch: Partial<typeof hotspot>) => edit({ hotspot: { ...hotspot, ...patch } });
    return <>
      <StoryText label={zh ? '点击文案' : 'Label'} value={hotspot.label} change={label => update({ label })} />
      <div className="otv-ig-pair">
        <StoryNumber label="X (%)" min={0} max={100 - hotspot.widthPct} value={hotspot.xPct} change={xPct => update({ xPct })} />
        <StoryNumber label="Y (%)" min={0} max={100 - hotspot.heightPct} value={hotspot.yPct} change={yPct => update({ yPct })} />
        <StoryNumber label={zh ? '宽 (%)' : 'Width (%)'} min={1} max={100 - hotspot.xPct}
          value={hotspot.widthPct} change={widthPct => update({ widthPct })} />
        <StoryNumber label={zh ? '高 (%)' : 'Height (%)'} min={1} max={100 - hotspot.yPct}
          value={hotspot.heightPct} change={heightPct => update({ heightPct })} />
      </div>
      <label><input type="checkbox" checked={!!event.pauseClip} onChange={input => edit({ pauseClip: input.target.checked })} />
        {zh ? '暂停等待点击' : 'Pause until clicked'}</label>
      <Target story={story} zh={zh} value={hotspot.targetNodeId} change={targetNodeId => update({ targetNodeId })} />
      <StoryText label={zh ? '点击反馈' : 'Feedback'} value={hotspot.feedbackText} change={feedbackText => update({ feedbackText })} />
      <Effects story={story} zh={zh} effects={hotspot.effects} change={effects => update({ effects })} />
    </>;
  }
  if (qte) {
    const update = (patch: Partial<typeof qte>) => edit({ qte: { ...qte, ...patch } });
    return <>
      <StoryText label={zh ? '操作提示' : 'Prompt'} value={qte.prompt} change={prompt => update({ prompt })} />
      <div className="otv-ig-pair">
        <StoryText label={zh ? '按键' : 'Key'} value={qte.key} change={key => update({ key })} />
        <StoryNumber label={zh ? '次数' : 'Taps'} min={1} step={1} value={qte.requiredTaps}
          change={requiredTaps => update({ requiredTaps })} />
        <StoryNumber label={zh ? '限时 (秒)' : 'Window (s)'} min={0.1} value={Number((qte.windowMs / 1000).toFixed(2))}
          change={seconds => update({ windowMs: Math.max(100, Math.round(seconds * 1000)) })} />
        <StoryNumber label={zh ? '重试次数' : 'Retries'} min={0} step={1} value={qte.maxRetries ?? 0}
          change={maxRetries => update({ maxRetries })} />
      </div>
      <Target story={story} zh={zh} label={zh ? '成功跳转' : 'Success'} value={qte.successTargetNodeId}
        change={successTargetNodeId => update({ successTargetNodeId })} />
      <Effects story={story} zh={zh} effects={qte.successEffects} change={successEffects => update({ successEffects })} />
      <Target story={story} zh={zh} label={zh ? '失败跳转' : 'Failure'} value={qte.failTargetNodeId}
        change={failTargetNodeId => update({ failTargetNodeId })} />
      <Effects story={story} zh={zh} effects={qte.failEffects} change={failEffects => update({ failEffects })} />
    </>;
  }
  return null;
}

function Events({ story, zh, node, update }: Editor) {
  const [kind, setKind] = useState<StoryTimedEvent['kind']>('variable_adjust');
  const names = eventNames(zh);
  return <>
    <Select label={zh ? '互动类型' : 'Interaction type'} options={names} value={kind} change={setKind} />
    <Button size="sm" variant="outline" icon={<RiAddLine />} onClick={() => update({ events: [...node.events, newEvent(kind, zh)] })}>
      {zh ? '添加互动' : 'Add interaction'}
    </Button>
    {node.events.map((event, index) => {
      const edit = (patch: Partial<StoryTimedEvent>) => update({ events: node.events.with(index, { ...event, ...patch }) });
      return <section key={event.id} className="otv-ig-block">
        <header><strong>{names[event.kind]} · {index + 1}</strong>
          <RemoveItem label={zh ? '删除互动' : 'Remove interaction'} remove={() => update({ events: node.events.toSpliced(index, 1) })} />
        </header>
        <StoryText label={zh ? '名称' : 'Name'} value={event.label} change={label => edit({ label })} />
        <div className="otv-ig-pair">
          <StoryNumber label={zh ? '开始 (秒)' : 'At (s)'} min={0} value={Number((event.triggerAtMs / 1000).toFixed(2))}
            change={seconds => edit({ triggerAtMs: Math.max(0, Math.round(seconds * 1000)) })} />
          {(event.kind === 'hotspot' || event.endAtMs !== undefined) && <StoryNumber label={zh ? '结束 (秒)' : 'End (s)'}
            min={Number((event.triggerAtMs / 1000).toFixed(2))}
            value={event.endAtMs != null ? Number((event.endAtMs / 1000).toFixed(2)) : undefined}
            change={seconds => edit({ endAtMs: Math.max(event.triggerAtMs, Math.round(seconds * 1000)) })}
            clear={() => edit({ endAtMs: undefined })} />}
        </div>
        <EventFields story={story} zh={zh} event={event} edit={edit} />
      </section>;
    })}
  </>;
}

const STORY_DEFAULT = '__story_default__';

function Production({ editor, disabled, onGenerate }: {
  editor: Editor;
  disabled: boolean;
  onGenerate: (request: StoryNodeGenerateRequest) => Promise<void>;
}) {
  const { story, node, update, zh } = editor;
  const { characterIds = [] } = node;
  const models = useProductionModels();
  const [image, setImage] = useState(STORY_DEFAULT);
  const [video, setVideo] = useState(STORY_DEFAULT);
  const [duration, setDuration] = useState<number>();
  const [parentId, setParentId] = useState<string>();
  const [inherit, setInherit] = useState<boolean>();
  const [useReferences, setUseReferences] = useState(true);
  const [target, setTarget] = useState<StoryNodeGenerateRequest['target']>();
  const promptSource = node.dialogue?.trim() || node.summary?.trim();
  const hasReferences = story.cast?.some(member =>
    characterIds.includes(member.id) && (member.referenceAssetPath || member.referenceUrl)) ?? false;
  const incoming = new Set(getIncomingParentNodeIds(story, node.id));
  const parents = story.nodes.filter(item => incoming.has(item.id));
  const hasMedia = (item: StoryNode) => getStoryNodeProductionStage(item) !== 'draft';
  const parent = parents.find(item => item.id === parentId) ?? parents.find(hasMedia) ?? parents[0];
  const continuing = !!parent && hasMedia(parent) && (inherit ?? true);
  const durationSec = duration ?? story.production?.defaultDurationSec ?? 5;
  const modelField = (kind: 'image' | 'video', label: string) => (
    <div className="otv-ig-field">
      <span>{label}</span>
      <SelectDropdown variant="outline" ariaLabel={label} testId={`inspector-${kind}-model`}
        value={kind === 'image' ? image : video} onValueChange={kind === 'image' ? setImage : setVideo}
        menuStyle={{ maxWidth: 'min(420px, 90vw)' }}
        options={[{ value: STORY_DEFAULT, label: zh ? '跟随全局' : 'Default' },
          ...models[kind === 'image' ? 'imageModel' : 'videoModel'].map(modelOption)]} />
    </div>
  );
  async function generate(kind: StoryNodeGenerateRequest['target']) {
    const model = kind === 'image' ? image : video;
    setTarget(kind);
    try {
      await onGenerate({
        nodeId: node.id, target: kind,
        ...(model !== STORY_DEFAULT && { model }),
        ...(kind === 'video' && { durationSec }),
        inheritParentLastFrame: continuing,
        ...(continuing && { parentNodeId: parent.id }),
        useCastReferences: hasReferences && useReferences,
      });
    } finally {
      setTarget(undefined);
    }
  }
  return <section className="otv-ig-block">
    <header>
      <strong>{zh ? '生成画面' : 'Generate'}</strong>
      {promptSource && <Button size="xs" variant="ghost" onClick={() => update({ visualPrompt: promptSource })}>
        {zh ? '用台词填充' : 'Use dialogue'}
      </Button>}
    </header>
    <StoryText label={zh ? '画面描述' : 'Visual prompt'} multiline testId="inspector-visual-prompt"
      value={node.visualPrompt} change={visualPrompt => update({ visualPrompt })} />
    {!!story.cast?.length && <div className="otv-ig-field">
      <span>{zh ? '出场角色' : 'Cast'}</span>
      <div className="otv-ig-cast-chips">
        {story.cast.map(member => {
          const checked = characterIds.includes(member.id);
          const src = storyMediaUrl(story.projectId, member.referenceAssetPath, member.referenceUrl);
          return <Button key={member.id} size="xs" variant="outline" aria-pressed={checked}
            onClick={() => update({ characterIds: checked
              ? characterIds.filter(id => id !== member.id) : [...characterIds, member.id] })}>
            {src && <img className="otv-ig-cast-thumb" src={src} alt="" />}
            <span className="otv-ig-ellipsis">{member.name}</span>
          </Button>;
        })}
      </div>
    </div>}
    {modelField('image', zh ? '图片模型' : 'Image model')}
    <div className="otv-ig-video-settings">
      {modelField('video', zh ? '视频模型' : 'Video model')}
      <Select label={zh ? '时长' : 'Length'} value={String(durationSec)}
        options={{ 5: '5s', 8: '8s', 10: '10s', [durationSec]: `${durationSec}s` }}
        change={value => setDuration(Number(value))} />
    </div>
    {(parent && hasMedia(parent) || hasReferences) && <div className="otv-ig-continuity">
      {parent && hasMedia(parent) && <>
        <label><input type="checkbox" checked={continuing}
          onChange={event => setInherit(event.target.checked)} />{zh ? '衔接上一幕画面' : 'Continue from previous scene'}</label>
        {parents.filter(hasMedia).length > 1 && <SelectDropdown variant="outline" ariaLabel={zh ? '选择上一幕' : 'Previous scene'}
          value={parent.id} onValueChange={setParentId} menuStyle={{ maxWidth: 300 }}
          options={parents.filter(hasMedia).map(item => ({ value: item.id, label: `${item.code} · ${item.title}` }))} />}
        {continuing && <span className="otv-ig-chip">{zh ? '承接' : 'From'} {parent.code} · {parent.title}</span>}
      </>}
      {hasReferences && <label><input type="checkbox" checked={useReferences}
        onChange={event => setUseReferences(event.target.checked)} />{zh ? '参考角色形象' : 'Use cast portraits'}</label>}
    </div>}
    <div className="otv-ig-production-actions">
      <Button size="sm" variant="secondary" data-testid="inspector-gen-image" disabled={disabled}
        loading={target === 'image'} onClick={() => generate('image')}>{zh ? '生成分镜图' : 'Generate image'}</Button>
      <Button size="sm" variant="primary" data-testid="inspector-gen-video" disabled={disabled}
        loading={target === 'video'} onClick={() => generate('video')}>{zh ? '生成视频' : 'Generate video'}</Button>
    </div>
  </section>;
}

function Media({ editor, props }: { editor: Editor; props: StoryNodeInspectorProps }) {
  const { node, story, zh, update } = editor;
  const { onRenderNodeVideo, onGenerateNodeMedia, onLinkNodeToCanvas, onSyncNodeFromCanvas } = props;
  const stage = getStoryNodeProductionStage(node);
  const stages = zh ? { draft: '草稿', storyboard: '分镜图', video: '视频' }
    : { draft: 'Draft', storyboard: 'Storyboard', video: 'Video' };
  const { media } = node;
  const [working, setWorking] = useState(false);
  const pending = working || !!props.generating;
  const [error, setError] = useState('');
  const kinds = zh ? { storyboard: '分镜', video: '视频', image: '图片', placeholder: '待生成' }
    : { storyboard: 'Storyboard', video: 'Video', image: 'Image', placeholder: 'Draft' };
  const assets = props.projectAssets.filter(asset => (asset.kind === 'image' || asset.kind === 'video') && asset.projectId === story.projectId);
  const src = storyMediaUrl(story.projectId, media.assetPath, media.url);
  const poster = storyMediaUrl(story.projectId, media.posterPath, media.posterUrl);
  const usage = media.assetPath ? story.nodes.filter(item => item.media.assetPath === media.assetPath).length : 0;
  const setDuration = (durationMs: number) => update({ media: { ...media, durationMs: Math.max(1, Math.round(durationMs)) } });
  const out = (time?: number) => time != null && (time > media.durationMs || time < 0);
  const issues = props.validation?.issues.filter(issue => issue.nodeId === node.id && issue.code === 'timing_out_of_bounds') ?? [];
  // Generation can repair timing after the swap report is captured.
  const bounds: string[] = [];
  for (const item of node.events) {
    const times = [item.triggerAtMs, item.endAtMs].filter((t): t is number => out(t));
    if (times.length) bounds.push(`${item.label || eventNames(zh)[item.kind]} · ${times.map(t => `${(t / 1000).toFixed(1)}s`).join(' / ')}`);
  }
  const choiceTime = node.choiceTrigger?.triggerAtMs;
  if (out(choiceTime) && choiceTime != null) bounds.push(`${zh ? '选项' : 'Choices'} · ${(choiceTime / 1000).toFixed(1)}s`);
  async function run(action: () => Promise<void>) {
    setWorking(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : (zh ? '操作失败' : 'Operation failed'));
    } finally {
      setWorking(false);
    }
  }
  async function swap(asset: AssetItem) {
    const { kind, relativePath: assetPath } = asset;
    if (kind !== 'video' && kind !== 'image') return;
    let durationMs = media.durationMs;
    if (kind === 'video') {
      const seconds = asset.durationSec || (await api.probeMedia(story.projectId, assetPath)).durationSec;
      if (!(seconds > 0 && Number.isFinite(seconds))) throw new Error(zh ? '无法读取视频时长' : 'Video duration unavailable');
      durationMs = Math.max(1, Math.round(seconds * 1000));
    }
    await props.onSwapMedia(node.id, {
      kind, assetPath, durationMs, url: storyMediaUrl(story.projectId, assetPath, asset.url),
      audioPath: media.audioPath, audioUrl: media.audioUrl, sourceCanvasId: media.sourceCanvasId,
      sourceCanvasNodeId: media.sourceCanvasNodeId, sourceShotId: media.sourceShotId,
    });
  }
  return <>
    <header>
      <span className="otv-ig-chip" data-stage={stage}>{stages[stage]}</span>
      <strong>{zh ? '素材' : 'Media'} · {kinds[media.kind]}</strong>
      {usage > 1 && <span className="otv-ig-chip" data-severity="warning">{zh ? `被 ${usage} 个片段共用` : `Used by ${usage} scenes`}</span>}
    </header>
    <div className="otv-ig-media">
      {media.kind === 'video' && src ? <video controls playsInline muted preload="metadata" src={src} poster={poster || undefined} />
        : src || poster ? <img src={src || poster} alt={node.title} /> : <span>{node.title}</span>}
    </div>
    {onGenerateNodeMedia && <Production editor={editor} disabled={pending}
      onGenerate={request => run(() => onGenerateNodeMedia(request))} />}
    {(onLinkNodeToCanvas || (media.sourceCanvasNodeId && onSyncNodeFromCanvas)) && <section className="otv-ig-block">
      <header>
        <strong>{zh ? '高级编辑' : 'Canvas editing'}</strong>
        {media.sourceCanvasNodeId && <span className="otv-ig-chip" data-severity="success">
          {zh ? '已连画布' : 'Linked'}
        </span>}
      </header>
      {onLinkNodeToCanvas && <Button size="sm" variant="outline" disabled={pending} data-testid="inspector-link-canvas"
        onClick={() => run(() => onLinkNodeToCanvas(node.id, 'video'))}>{zh ? '去画布编辑' : 'Edit on canvas'}</Button>}
      {media.sourceCanvasNodeId && onSyncNodeFromCanvas && <Button size="sm" variant="secondary" disabled={pending}
        data-testid="inspector-sync-canvas" onClick={() => run(() => onSyncNodeFromCanvas(node.id))}>
        {zh ? '同步画布成品' : 'Sync canvas output'}
      </Button>}
    </section>}
    <Divider />
    <strong>{zh ? '素材与时长' : 'Media & duration'}</strong>
    {media.kind !== 'video' && onRenderNodeVideo && <Button size="sm" variant="secondary" icon={<RiVideoAddLine />}
      data-testid="inspector-render-video" disabled={pending} onClick={() => run(() => onRenderNodeVideo(node.id))}>
      {zh ? '生成动态预览' : 'Render preview clip'}
    </Button>}
    <StoryNumber label={zh ? '时长 (秒)' : 'Duration (s)'} min={0.1} value={Number((media.durationMs / 1000).toFixed(2))}
      change={seconds => setDuration(seconds * 1000)} />
    <div className="otv-ig-field">
      <span>{zh ? '替换素材' : 'Replace media'}</span>
      <SelectDropdown
        variant="outline"
        size="sm"
        ariaLabel={zh ? '替换素材' : 'Replace media'}
        value=""
        disabled={pending || !assets.length}
        placeholder={assets.length ? (zh ? '选择项目素材' : 'Choose a project asset') : (zh ? '暂无图片或视频' : 'No videos or images')}
        style={{ width: '100%' }}
        menuStyle={{ maxWidth: 300 }}
        options={assets.map(asset => ({
          value: asset.id,
          label: asset.durationSec ? `${asset.name} · ${asset.durationSec}s` : asset.name,
        }))}
        onValueChange={assetId => {
          const asset = assets.find(item => item.id === assetId);
          if (asset) void run(() => swap(asset));
        }}
      />
    </div>
    {media.previousMedia && <Button size="xs" variant="outline" icon={<RiArrowGoBackLine />} disabled={pending}
      onClick={() => run(() => props.onRevertMedia(node.id))}>{zh ? '撤销替换' : 'Undo replace'}</Button>}
    {(media.kind === 'placeholder' || media.kind === 'storyboard') && <label>
      <input type="checkbox" checked={!!media.placeholderConfirmed}
        onChange={input => update({ media: { ...media, placeholderConfirmed: input.target.checked } })} />
      {zh ? '允许用分镜图导出' : 'Allow storyboard in export'}
    </label>}
    {(bounds.length > 0 || issues.length > 0) && <div className="otv-ig-block" role="alert" data-severity="error">
      <strong>{zh ? '互动时间超出片段时长' : 'Timing out of bounds'}</strong>
      {(bounds.length ? bounds : issues.map(issue => issue.message)).map((text, index) => <div key={index}>{text}</div>)}
      <Button size="xs" variant="secondary" disabled={pending} onClick={() => run(() => props.onFixTiming(node.id))}>
        {zh ? '自动对齐时间' : 'Fix timing'}
      </Button>
    </div>}
    {error && <div role="alert">{error}</div>}
  </>;
}

function Basics({ editor, onChangeStory }: { editor: Editor; onChangeStory: StoryNodeInspectorProps['onChangeStory'] }) {
  const { node, update, story, zh } = editor;
  const ending = node.ending ?? { id: node.id, kind: 'neutral', title: node.title };
  const entry = node.id === story.startNodeId;
  return <>
    <div className="otv-ig-pair">
      <StoryText label={zh ? '编号' : 'Code'} value={node.code} change={code => update({ code })} />
      <Select label={zh ? '片段类型' : 'Scene type'} value={node.role}
        options={zh ? { main: '主线', branch: '分支', converge: '汇合', ending: '结局' }
          : { main: 'Main', branch: 'Branch', converge: 'Merge', ending: 'Ending' }}
        change={role => update({ role, ending: role === 'ending' ? ending : undefined })} />
    </div>
    <StoryText label={zh ? '标题' : 'Title'} value={node.title} change={title => update({ title })} />
    <Button size="xs" variant="outline" disabled={entry} onClick={() => onChangeStory({ ...story, startNodeId: node.id })}>
      {entry ? (zh ? '当前开场' : 'Opening scene') : (zh ? '设为开场' : 'Set as opening')}
    </Button>
    <StoryText label={zh ? '说话人' : 'Speaker'} value={node.speaker} change={speaker => update({ speaker })} />
    <StoryText label={zh ? '台词' : 'Dialogue'} multiline value={node.dialogue} change={dialogue => update({ dialogue })} />
    {node.role === 'ending' && <section className="otv-ig-block">
      <StoryText label={zh ? '结局标题' : 'Ending title'} value={ending.title} change={title => update({ ending: { ...ending, title } })} />
      <Select label={zh ? '结局类型' : 'Ending type'} value={ending.kind}
        options={zh ? { good: '好结局', bad: '坏结局', true: '真结局', hidden: '隐藏结局', neutral: '普通结局' }
          : { good: 'Good', bad: 'Bad', true: 'True', hidden: 'Hidden', neutral: 'Neutral' }}
        change={kind => update({ ending: { ...ending, kind } })} />
      <StoryText label={zh ? '结局描述' : 'Ending description'} multiline value={ending.summary}
        change={summary => update({ ending: { ...ending, summary } })} />
    </section>}
  </>;
}

export function StoryNodeInspector(props: StoryNodeInspectorProps) {
  const { story, node, onChangeStory, locale } = props;
  const zh = locale === 'zh-CN';
  const [tab, setTab] = useState<string>(props.initialTab ?? 'basic');
  if (!node) return <div className="otv-ig-empty">{zh ? '点击任意片段开始编辑' : 'Select a scene to edit'}</div>;
  const editor: Editor = {
    story, node, zh, update: patch => onChangeStory({
      ...story, nodes: story.nodes.map(item => item.id === node.id ? { ...item, ...patch } : item),
    }),
  };
  const issues = props.validation?.issues.filter(issue => issue.nodeId === node.id) ?? [];
  const tabs = zh ? { basic: '剧情', media: '画面', choices: '选项', events: '互动' }
    : { basic: 'Story', media: 'Visual', choices: 'Choices', events: 'Events' };
  const disabled = (key: string) => node.role === 'ending' && (
    (key === 'choices' && !node.choices.length && !node.nextNodeId && !node.choiceTrigger)
    || (key === 'events' && !node.events.length)
  );
  const current = disabled(tab) ? 'basic' : tab;
  return <aside className="otv-ig-side" data-testid="story-inspector">
    <header className="otv-ig-actions">
      <Button size="xs" icon={<RiPlayLine />} onClick={() => props.onPlayFromNode(node.id)}>{zh ? '从这试玩' : 'Play here'}</Button>
      <IconButton variant="ghost" size="xs" icon={<RiFileCopyLine />} aria-label={zh ? '复制片段' : 'Duplicate scene'}
        onClick={() => props.onDuplicateNode(node.id)} />
      <RemoveItem label={zh ? '删除片段' : 'Delete scene'} remove={() => props.onDeleteNode(node.id)} />
    </header>
    <nav className="otv-ig-tabs">
      {Object.entries(tabs).map(([key, label]) => <Button key={key} size="xs" variant="ghost" aria-pressed={key === current}
        disabled={disabled(key)} onClick={() => setTab(key)}>
        {label}{key === 'media' && issues.some(issue => issue.code === 'timing_out_of_bounds') && ' !'}
      </Button>)}
    </nav>
    <div key={`${node.id}:${current}`} className="otv-ig-scroll">
      {current !== 'media' && issues.map(issue => <div key={issue.id} className="otv-ig-note" data-severity={issue.severity}>
        {zh ? `${issue.message} · ${issue.fixHint}` : englishIssues[issue.code]}
        {issue.code === 'timing_out_of_bounds' && <Button size="xs" variant="ghost" onClick={() => setTab('media')}>
          {zh ? '检查时间' : 'Review timing'}
        </Button>}
      </div>)}
      {current === 'basic' && <Basics editor={editor} onChangeStory={onChangeStory} />}
      {current === 'media' && <Media editor={editor} props={props} />}
      {current === 'choices' && <Choices {...editor} />}
      {current === 'events' && <Events {...editor} />}
    </div>
  </aside>;
}
