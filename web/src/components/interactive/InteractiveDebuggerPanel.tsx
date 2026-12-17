import { useState } from 'react';
import { Button } from 'open-design-ui/button';
import { Divider } from 'open-design-ui/divider';
import RiBugLine from 'open-design-ui/icons/bug-line';
import { buildInitialVariables } from '@shared/interactive-engine';
import type { InteractiveStoryDocument, PlaySessionState, StoryVariableMap } from '@shared/interactive-types';
import { SelectDropdown } from '@/components/common/SelectDropdown';
import './interactive.css';

export interface InteractiveDebuggerPanelProps {
  story: InteractiveStoryDocument;
  session: PlaySessionState;
  onLaunchDebug: (startNodeId: string, initialVariables: StoryVariableMap) => void;
  onRewindNode: (nodeId: string) => void;
  locale: 'zh-CN' | 'en-US';
}

export function InteractiveDebuggerPanel({
  story, session, onLaunchDebug, onRewindNode, locale,
}: InteractiveDebuggerPanelProps) {
  const zh = locale === 'zh-CN';
  const [start, setStart] = useState(session.currentNodeId);
  const [variables, setVariables] = useState(() => buildInitialVariables(story.variables, session.variables));
  const labels = new Map(story.nodes.map(node => [node.id, `${node.code} ${node.title}`]));
  const traces = session.trace.slice().reverse();
  const selected = labels.has(start) ? start : story.startNodeId;
  const value = (item: number | boolean) => typeof item === 'boolean' ? (item ? '✓' : '—') : item;
  const diff = (before: number | boolean, after: number | boolean) => `${value(before)} → ${value(after)}`;
  return (
    <section className="otv-ig-debugger" data-testid="interactive-debugger" style={{ display: 'grid', gap: 'var(--od-space-12)', padding: 'var(--od-space-12)' }}>
      <strong>{zh ? '指定起点试玩' : 'Start scene & values'}</strong>
      <form style={{ display: 'flex', gap: 'var(--od-space-10)', flexWrap: 'wrap', alignItems: 'center' }}
        onSubmit={event => { event.preventDefault(); onLaunchDebug(selected, buildInitialVariables(story.variables, variables)); }}>
        <SelectDropdown
          testId="debug-start-node"
          variant="outline"
          size="sm"
          ariaLabel={zh ? '起始节点' : 'Start scene'}
          value={selected}
          style={{ minWidth: 160, maxWidth: 260 }}
          menuStyle={{ maxWidth: 320 }}
          options={story.nodes.map(node => ({ value: node.id, label: labels.get(node.id) ?? node.id }))}
          onValueChange={setStart}
        />
        {story.variables.map(variable => {
          const current = variables[variable.id] ?? variable.initialValue;
          return (
            <label key={variable.id}>{variable.name}{' '}
              {variable.type === 'boolean'
                ? <input type="checkbox" data-testid={`debug-variable-${variable.id}`} checked={!!current}
                    onChange={event => setVariables({ ...variables, [variable.id]: event.target.checked })} />
                : <input type="number" className="otv-ig-input" data-testid={`debug-variable-${variable.id}`}
                    style={{ width: 76 }} min={variable.min} max={variable.max} step="any" required
                    value={Number.isNaN(current) ? '' : Number(current)}
                    onChange={event => setVariables({ ...variables, [variable.id]: event.target.valueAsNumber })} />}
            </label>
          );
        })}
        <Button type="submit" data-testid="debug-launch" icon={<RiBugLine />} disabled={!labels.has(selected)}>
          {zh ? '开始试玩' : 'Start preview'}
        </Button>
      </form>
      <Divider />
      <strong>{zh ? '当前数值' : 'Current values'}</strong>
      <div className="otv-ig-debug-vars" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--od-space-12)' }}>
        {story.variables.map(({ id, name }) => {
          const last = traces.find(entry => entry.beforeVars[id] !== entry.afterVars[id]);
          return (
            <span key={id} className="otv-ig-badge" data-testid={`debug-current-${id}`}>
              {name} <b>{value(session.variables[id])}</b>{' '}
              {last && <small style={{ color: 'var(--otv-accent)' }}>{diff(last.beforeVars[id], last.afterVars[id])}</small>}
            </span>
          );
        })}
      </div>
      <strong>{zh ? '跳转记录' : 'History'}</strong>
      <div data-testid="debug-trace" style={{ maxHeight: 280, overflow: 'auto' }}>
        {traces.map(entry => (
          <article key={entry.seq} className="otv-ig-trace-row" style={{ paddingBlock: 'var(--od-space-8)' }}>
            <small>#{entry.seq} · {(entry.atMs / 1000).toFixed(1)}s</small>
            <div>
              <Button size="xs" variant="secondary" disabled={!session.nodeSnapshots[entry.fromNodeId]}
                onClick={() => onRewindNode(entry.fromNodeId)}>{labels.get(entry.fromNodeId) ?? entry.fromNodeId}</Button>
              {entry.toNodeId && ` → ${labels.get(entry.toNodeId) ?? entry.toNodeId}`}
            </div>
            {story.variables.map(({ id, name }) => entry.beforeVars[id] !== entry.afterVars[id] &&
              <strong key={id}>{name} {diff(entry.beforeVars[id], entry.afterVars[id])} </strong>)}
            <div>{entry.label && `${entry.label} · `}{entry.reason}</div>
          </article>
        ))}
      </div>
    </section>
  );
}
