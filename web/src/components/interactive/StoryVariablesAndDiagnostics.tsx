import { useState } from 'react';
import { Badge } from 'open-design-ui/badge';
import { Button } from 'open-design-ui/button';
import { Divider } from 'open-design-ui/divider';
import RiAddLine from 'open-design-ui/icons/add-line';
import RiPlayLine from 'open-design-ui/icons/play-line';
import RiGitBranchLine from 'open-design-ui/icons/git-branch-line';
import { buildInitialVariables } from '@shared/interactive-engine';
import type {
  InteractiveStoryDocument, SimulationResult, StoryNode, StoryVariableDef, StoryVariableMap,
  ValidationReport,
} from '@shared/interactive-types';
import { englishIssues, RemoveItem, StoryNumber, StoryText } from './StoryNodeInspector';
import './interactive.css';

export interface StoryVariablesAndDiagnosticsProps {
  story: InteractiveStoryDocument;
  validation: ValidationReport | null;
  simulation: SimulationResult | null;
  simulating?: boolean;
  onChangeStory: (next: InteractiveStoryDocument) => void;
  onFocusNode: (nodeId: string) => void;
  onFixTiming: (nodeId: string) => Promise<void>;
  onRunFullSimulation: () => Promise<void>;
  onPlayPath?: (startNodeId: string, initialVars?: StoryVariableMap) => void;
  locale: 'zh-CN' | 'en-US';
}

function variableReferences(node: StoryNode) {
  const ids = new Set<string>();
  function include(items?: { variableId: string }[]) {
    items?.forEach(item => ids.add(item.variableId));
  }
  for (const choice of node.choices) {
    include(choice.condition?.clauses);
    include(choice.effects);
  }
  for (const event of node.events) {
    include(event.effects);
    include(event.hotspot?.effects);
    include(event.qte?.successEffects);
    include(event.qte?.failEffects);
    for (const branch of event.branches ?? []) {
      include(branch.condition?.clauses);
      include(branch.effects);
    }
  }
  return ids;
}

function Variables({ story, onChangeStory, onFocusNode, locale }: StoryVariablesAndDiagnosticsProps) {
  const zh = locale === 'zh-CN';
  const references = story.nodes.map(node => ({ node, ids: variableReferences(node) }));
  const change = (variables: StoryVariableDef[]) => onChangeStory({ ...story, variables });
  const types = zh ? { number: '数值', boolean: '线索' } : { number: 'Number', boolean: 'Flag' };
  return <>
    <div className="otv-ig-pair">
      {(['number', 'boolean'] as const).map(type => <Button size="xs" variant="outline" key={type} icon={<RiAddLine />}
        onClick={() => change([...story.variables, {
          id: crypto.randomUUID(), type, name: `${types[type]} ${story.variables.length + 1}`, initialValue: type === 'number' ? 0 : false,
        }])}>{types[type]}</Button>)}
    </div>
    {story.variables.map((variable, index) => {
      const edit = (patch: Partial<StoryVariableDef>) => change(story.variables.with(index, { ...variable, ...patch }));
      const usedBy = references.filter(item => item.ids.has(variable.id));
      const used = usedBy.length > 0;
      return <section className="otv-ig-block" key={variable.id}>
        <header>
          <strong>{types[variable.type]} · {index + 1}</strong>
          <RemoveItem label={zh ? '删除变量' : 'Remove variable'} disabled={used}
            remove={() => change(story.variables.toSpliced(index, 1))} />
        </header>
        <StoryText label={zh ? '变量名称' : 'Name'} value={variable.name} change={name => edit({ name })} />
        {variable.type === 'number' ? <>
          <StoryNumber label={zh ? '初值' : 'Initial value'} value={Number(variable.initialValue)}
            change={initialValue => edit({ initialValue })} />
          <div className="otv-ig-pair">
            <StoryNumber label={zh ? '下限' : 'Minimum'} value={variable.min} max={variable.max}
              change={min => edit({ min })} clear={() => edit({ min: undefined })} />
            <StoryNumber label={zh ? '上限' : 'Maximum'} value={variable.max} min={variable.min}
              change={max => edit({ max })} clear={() => edit({ max: undefined })} />
          </div>
          {buildInitialVariables([variable])[variable.id] !== variable.initialValue &&
            <small>{zh ? '实际初值会限制在上下限内' : 'Initial value is clamped to these limits'}</small>}
        </> : <label><input type="checkbox" checked={!!variable.initialValue}
          onChange={input => edit({ initialValue: input.target.checked })} /> {zh ? '初始已获得' : 'Initially collected'}</label>}
        <label><input type="checkbox" checked={!!variable.showInHud} onChange={input => edit({ showInHud: input.target.checked })} />
          {zh ? '在播放器中显示' : 'Show in HUD'}</label>
        {variable.showInHud && <StoryText label={zh ? '显示名称' : 'HUD label'} value={variable.hudLabel}
          change={hudLabel => edit({ hudLabel })} />}
        {used && <div className="otv-ig-links">
          <small>{zh ? '删除前请先移除以下引用' : 'Remove references before deleting'}</small>
          {usedBy.map(({ node }) => <Button key={node.id} size="xs" variant="ghost"
            onClick={() => onFocusNode(node.id)}>{node.code}</Button>)}
        </div>}
      </section>;
    })}
  </>;
}

function Diagnostics({ story, validation, onFocusNode, onFixTiming, locale }: StoryVariablesAndDiagnosticsProps) {
  const zh = locale === 'zh-CN';
  const [fixing, setFixing] = useState('');
  const [error, setError] = useState('');
  if (!validation) return <div className="otv-ig-empty">{zh ? '等待体检结果' : 'Awaiting validation'}</div>;
  const { budgetExceeded, issues, publishable } = validation;
  const errors = issues.filter(issue => issue.severity === 'error').length;
  const shared = validation.stats.sharedMediaAssets;
  const byId = new Map(story.nodes.map(node => [node.id, node]));
  const status = budgetExceeded ? (zh ? '预算超限，未完整验证' : 'Budget exceeded · incomplete')
    : publishable ? (zh ? '通过，可发布' : 'Ready to publish') : (zh ? `阻断发布 · ${errors} 项错误` : `Blocked · ${errors} errors`);
  const severityNames = zh ? { error: '错误', warning: '警告', info: '提示' }
    : { error: 'Errors', warning: 'Warnings', info: 'Info' };
  return <>
    <div className="otv-ig-note" role="status" data-severity={budgetExceeded ? 'warning' : publishable ? 'success' : 'error'}>
      <strong>{status}</strong>
      <div>{zh ? '已探索状态' : 'States explored'} {validation.exploredStates} / {validation.maxStatesBudget}</div>
    </div>
    {error && <div role="alert">{error}</div>}
    {(['error', 'warning', 'info'] as const).map(severity => {
      const group = issues.filter(issue => issue.severity === severity);
      if (!group.length) return null;
      return <section className="otv-ig-stack" key={severity}>
        <strong>{severityNames[severity]} · {group.length}</strong>
        {group.map(issue => {
          const node = issue.nodeId ? byId.get(issue.nodeId) : story.nodes[0];
          return <div className="otv-ig-note" key={issue.id} data-severity={severity}>
            <Button size="xs" variant="plain" className="otv-ig-item" disabled={!node} onClick={() => node && onFocusNode(node.id)}>
              <strong>{node && `${node.code} · `}{zh ? issue.message : englishIssues[issue.code]}</strong>
              {zh && <span>{issue.fixHint}</span>}
            </Button>
            {issue.code === 'timing_out_of_bounds' && node && <Button variant="secondary" size="xs" loading={fixing === node.id}
              disabled={!!fixing} onClick={async () => {
                setFixing(node.id);
                setError('');
                try {
                  await onFixTiming(node.id);
                } catch (failure) {
                  setError(String(failure));
                } finally {
                  setFixing('');
                }
              }}>{zh ? '一键修复' : 'Fix timing'}</Button>}
          </div>;
        })}
      </section>;
    })}
    <Divider />
    <strong>{zh ? '共享素材' : 'Shared media'} · {shared.length}</strong>
    {shared.map(item => {
      const label = item.assetPath.startsWith('data:image/svg+xml')
        ? (zh ? '内嵌分镜图 (SVG)' : 'Inline storyboard (SVG)')
        : item.assetPath.startsWith('data:')
          ? (zh ? '内嵌媒体数据' : 'Inline media')
          : (item.assetPath.split('/').at(-1) || item.assetPath);
      return <div key={item.assetPath} className="otv-ig-block">
        <strong>{label} × {item.nodeIds.length}</strong>
        <div className="otv-ig-links">{item.nodeIds.map(id => <Button key={id} size="xs" variant="secondary"
          onClick={() => onFocusNode(id)}>{byId.get(id)?.code ?? id}</Button>)}</div>
      </div>;
    })}
  </>;
}

function Endings({ story, validation, simulation, simulating, onRunFullSimulation, onPlayPath, onFocusNode, locale }: StoryVariablesAndDiagnosticsProps) {
  const zh = locale === 'zh-CN';
  const [error, setError] = useState('');
  const ranges = validation?.endingRanges ?? [];
  const paths = simulation?.enumeratedPaths ?? (simulation?.run ? [simulation.run] : []);
  const codes = new Map(story.nodes.map(node => [node.id, node.code]));
  const display = (value: boolean | number) => typeof value === 'number' ? value : value ? (zh ? '是' : 'Yes') : (zh ? '否' : 'No');
  return <>
    <strong>{zh ? '结局平衡' : 'Ending balance'}</strong>
    {(validation?.budgetExceeded || simulation?.budgetExceeded) &&
      <div className="otv-ig-note" data-severity="warning">{zh ? '预算超限，仅展示已探索的路径' : 'Budget exceeded. Partial results only.'}</div>}
    <div className="otv-ig-table-wrap">
      <table>
        <thead><tr><th>{zh ? '结局' : 'Ending'}</th><th>{zh ? '可达' : 'Reachable'}</th><th>{zh ? '路径' : 'Paths'}</th>
          {story.variables.map(variable => <th key={variable.id}>{variable.name}</th>)}</tr></thead>
        <tbody>{ranges.map(range => <tr key={range.nodeId}>
          <td><Button variant="ghost" size="xs" onClick={() => onFocusNode(range.nodeId)}>{range.endingTitle}</Button></td>
          <td>{!range.reachable && validation?.budgetExceeded ? '?' : display(range.reachable)}</td><td>{range.pathCount}</td>
          {story.variables.map(variable => {
            const values = range.variableRanges[variable.id];
            return <td key={variable.id}>{values ? `[${display(values.min)}, ${display(values.max)}]` : '—'}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <Button size="sm" loading={simulating} icon={<RiGitBranchLine />} onClick={async () => {
      setError('');
      try {
        await onRunFullSimulation();
      } catch (failure) {
        setError(String(failure));
      }
    }}>{zh ? '全路径确定性模拟' : 'Simulate all paths'}</Button>
    {error && <div role="alert">{error}</div>}
    {simulation && <>
      <strong>{zh ? '覆盖结局' : 'Endings reached'} {simulation.reachableEndingIds.length}/{simulation.totalEndings}
        {' · '}{paths.length} {zh ? '条路径' : 'paths'}</strong>
      {paths.map((path, index) => {
        const start = path.nodeSequence[0];
        const initial = path.trace[0]?.beforeVars ?? buildInitialVariables(story.variables);
        const decisions = path.trace.filter(trace => trace.trigger !== 'start' && trace.label).map(trace => trace.label);
        return <Button key={index} className="otv-ig-item otv-ig-path" size="xs" variant="outline"
          disabled={!start || !onPlayPath} onClick={() => onPlayPath?.(start, { ...initial })}>
          <strong><RiPlayLine size={15} /> {index + 1} · {path.ending?.title || path.status}</strong>
          <span>{path.nodeSequence.map(id => codes.get(id) ?? id).join(' → ')}</span>
          {!!decisions.length && <small>{decisions.join(' · ')}</small>}
        </Button>;
      })}
    </>}
  </>;
}

export function StoryVariablesAndDiagnostics(props: StoryVariablesAndDiagnosticsProps) {
  const zh = props.locale === 'zh-CN';
  const [tab, setTab] = useState('variables');
  const errors = props.validation?.issues.filter(issue => issue.severity === 'error').length ?? 0;
  const tabs = zh ? { variables: '变量表', diagnostics: '逻辑体检', endings: '结局平衡' }
    : { variables: 'Variables', diagnostics: 'Checks', endings: 'Endings' };
  return <section className="otv-ig-side" data-testid="story-diagnostics">
    <nav className="otv-ig-tabs">
      {Object.entries(tabs).map(([key, text]) => <Button key={key} variant="ghost" size="xs"
        aria-pressed={tab === key} onClick={() => setTab(key)}>
        {text}{key === 'diagnostics' && errors > 0 && <Badge variant="danger" size="sm" count={errors} />}
      </Button>)}
    </nav>
    <div className="otv-ig-scroll" key={tab}>
      {tab === 'variables' && <Variables {...props} />}
      {tab === 'diagnostics' && <Diagnostics {...props} />}
      {tab === 'endings' && <Endings {...props} />}
    </div>
  </section>;
}
