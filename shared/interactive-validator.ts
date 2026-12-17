import { createPlaySession, getStoryEdges, getVisibleChoices, resolveBranchInteraction, stepPlaySession } from './interactive-engine.ts';
import type {
  EndingVariableRange, InteractiveStoryDocument, PlayAction, PlaySessionState,
  SimulatedPathSummary, SimulationRequest, SimulationResult, SimulationStepInput,
  StoryEdgeDiagnostic, StoryNode, ValidationIssue, ValidationIssueCode, ValidationReport,
} from './interactive-types.ts';

function summarize(state: PlaySessionState): SimulatedPathSummary {
  return { nodeSequence: state.currentPath, finalVariables: state.variables, ending: state.completedEnding,
    status: state.status, trace: state.trace };
}

function* successors(story: InteractiveStoryDocument, node: StoryNode, initial: PlaySessionState) {
  let state = initial;
  if (state.status === 'playing') {
    const hotspots = node.events.filter(event => event.kind === 'hotspot' && event.triggerAtMs >= state.currentTimeMs)
      .sort((left, right) => left.triggerAtMs - right.triggerAtMs);
    for (const event of hotspots) {
      const tick = stepPlaySession(story, state, { type: 'time_update', timeMs: event.triggerAtMs });
      state = tick.state;
      if (tick.transitioned) { yield state; return; }
      if (state.status !== 'playing') break;
      const click = stepPlaySession(story, state, { type: 'hotspot_click', eventId: event.id });
      if (click.changed) yield click.state;
    }
    if (state.status === 'playing') {
      const result = stepPlaySession(story, state, { type: 'clip_end' });
      state = result.state;
      if (result.transitioned) { yield state; return; }
    }
  }
  if (state.status === 'awaiting_choice') {
    for (const { choice, enabled } of getVisibleChoices(node, state.variables)) {
      if (!enabled) continue;
      const result = stepPlaySession(story, state, { type: 'choose', choiceId: choice.id });
      if (result.transitioned) yield result.state;
    }
    const timeout = stepPlaySession(story, state, { type: 'timeout' });
    if (timeout.transitioned) yield timeout.state;
  } else if (state.status === 'awaiting_qte' && state.activePromptEventId) {
    const eventId = state.activePromptEventId;
    const win = stepPlaySession(story, state, { type: 'qte_result', eventId, success: true });
    if (win.changed) yield win.state;
    // Advance retries directly to the terminal failure branch so maxRetries does not multiply state space.
    let failState = state;
    const maxAttempts = (node.events.find(e => e.id === eventId)?.qte?.maxRetries ?? 0) + 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const lose = stepPlaySession(story, failState, { type: 'qte_result', eventId, success: false });
      if (!lose.changed) break;
      failState = lose.state;
      if (lose.transitioned || failState.status !== 'awaiting_qte') {
        yield failState;
        break;
      }
    }
  }
}

function explore(
  story: InteractiveStoryDocument,
  request: SimulationRequest,
  visit: (state: PlaySessionState) => void,
  onDeadEnd?: (nodeId: string) => void,
) {
  const maxStatesBudget = Math.max(0, Math.floor(request.maxStatesBudget ?? 4000));
  const nodes = new Map(story.nodes.map(node => [node.id, node]));
  const queue: PlaySessionState[] = [];
  const initial = createPlaySession(story, { ...request, autoStart: true });
  if (initial.status !== 'title') queue.push(initial);
  let exploredStates = 0;
  let budgetExceeded = queue.length > maxStatesBudget;
  while (queue.length && !budgetExceeded) {
    const state = queue.shift()!;
    exploredStates++;
    visit(state);
    if (state.status === 'ended') continue;
    const node = nodes.get(state.currentNodeId)!;
    let produced = 0;
    for (const child of successors(story, node, state)) {
      produced++;
      if (child.currentPath.length > state.currentPath.length && state.currentPath.includes(child.currentNodeId)) continue;
      if (exploredStates + queue.length >= maxStatesBudget) {
        budgetExceeded = true;
        break;
      }
      queue.push(child);
    }
    if (!budgetExceeded && produced === 0 && node.role !== 'ending') {
      onDeadEnd?.(node.id);
    }
  }
  return { exploredStates, maxStatesBudget, budgetExceeded };
}

function actionFor(step: SimulationStepInput, state: PlaySessionState): PlayAction {
  switch (step.type) {
    case 'choose': return { type: step.type, choiceId: step.choiceId ?? '' };
    case 'hotspot_click': return { type: step.type, eventId: step.eventId ?? state.activePromptEventId ?? '' };
    case 'qte_result': return { type: step.type, eventId: step.eventId ?? state.activePromptEventId ?? '', success: step.success === true };
    case 'clip_end':
    case 'timeout': return { type: step.type };
  }
}

export function simulateInteractiveStory(story: InteractiveStoryDocument, request: SimulationRequest = {}): SimulationResult {
  const totalEndings = story.nodes.filter(node => node.role === 'ending').length;
  const endings = new Set<string>();
  if (request.enumerateAll) {
    const enumeratedPaths: SimulatedPathSummary[] = [];
    const { exploredStates, budgetExceeded } = explore(story, request, state => {
      if (state.status !== 'ended') return;
      enumeratedPaths.push(summarize(state));
      if (state.completedEnding) endings.add(state.completedEnding.id);
    });
    return { ok: !budgetExceeded && exploredStates > 0, deterministic: true, enumeratedPaths,
      budgetExceeded, exploredStates, reachableEndingIds: [...endings], totalEndings };
  }
  let state = createPlaySession(story, { ...request, autoStart: true });
  const budget = request.maxStatesBudget ?? 4000;
  let exploredStates = 1;
  let ok = state.status !== 'title';
  let budgetExceeded = exploredStates > budget;
  function advance(action: PlayAction) {
    const result = stepPlaySession(story, state, action);
    if (result.transitioned && exploredStates >= budget) {
      budgetExceeded = true;
      return false;
    }
    if (result.transitioned) exploredStates++;
    state = result.state;
    return result.changed;
  }
  function playUntilPrompt(step?: SimulationStepInput) {
    const visited = new Set<string>();
    while (state.status === 'playing' && !budgetExceeded) {
      if (visited.has(state.currentNodeId)) { ok = false; break; }
      visited.add(state.currentNodeId);
      const node = story.nodes.find(item => item.id === state.currentNodeId)!;
      const event = step?.eventId ? node.events.find(item => item.id === step.eventId) : undefined;
      const atMs = step?.eventId
        ? (event ? (step.atMs ?? event.triggerAtMs) : undefined)
        : step?.atMs;
      if (atMs !== undefined) {
        advance({ type: 'time_update', timeMs: atMs });
        break;
      }
      if (!advance({ type: 'clip_end' }) || (state.status === 'playing' && state.currentNodeId === node.id)) break;
    }
  }
  for (const step of request.steps ?? []) {
    if (step.type !== 'clip_end') playUntilPrompt(step);
    if (budgetExceeded || !advance(actionFor(step, state))) { ok = false; break; }
  }
  if (ok) playUntilPrompt();
  if (state.completedEnding) endings.add(state.completedEnding.id);
  return { ok: ok && !budgetExceeded, deterministic: true, run: summarize(state), budgetExceeded,
    exploredStates, reachableEndingIds: [...endings], totalEndings };
}

function components(start: string, graph: Map<string, string[]>) {
  const reverse = new Map<string, string[]>();
  const order: string[] = [];
  const seen = new Set<string>();
  const stack = [{ id: start, exit: false }];
  while (stack.length) {
    const { id, exit } = stack.pop()!;
    if (exit) { order.push(id); continue; }
    if (seen.has(id) || !graph.has(id)) continue;
    seen.add(id);
    stack.push({ id, exit: true });
    for (const target of graph.get(id)!) {
      if (!reverse.has(target)) reverse.set(target, []);
      reverse.get(target)!.push(id);
      stack.push({ id: target, exit: false });
    }
  }
  const roots = new Map<string, string>();
  for (const root of order.reverse()) {
    const pending = [root];
    while (pending.length) {
      const id = pending.pop()!;
      if (roots.has(id)) continue;
      roots.set(id, root);
      for (const source of reverse.get(id) ?? []) pending.push(source);
    }
  }
  return roots;
}

function onStage(horizontal: number, vertical: number) {
  return [horizontal, vertical].every(value => Number.isFinite(value) && value >= 0 && value <= 100);
}

function includeEnding(range: EndingVariableRange, state: PlaySessionState) {
  range.reachable = true;
  range.pathCount++;
  for (const [id, value] of Object.entries(state.variables)) {
    const bounds = range.variableRanges[id] ??= { min: value, max: value };
    if (value < bounds.min) bounds.min = value;
    if (value > bounds.max) bounds.max = value;
  }
}

export function validateInteractiveStory(story: InteractiveStoryDocument, opts: {
  maxStatesBudget?: number; strictMedia?: boolean;
} = {}): ValidationReport {
  const issues: ValidationIssue[] = [];
  const edgeDiagnostics: StoryEdgeDiagnostic[] = [];
  const media = new Map<string, string[]>();
  const ranges = new Map<string, EndingVariableRange>();
  const graph = new Map(story.nodes.map(node => [node.id, getStoryEdges(node)]));
  const roots = components(story.startNodeId, new Map([...graph].map(([id, edges]) => [id, edges.map(edge => edge.targetNodeId)])));
  const reachable = new Set<string>();
  const taken = new Set<string>();
  const keyFor = (nodeId: string, kind: string, id?: string) => JSON.stringify([nodeId, kind, id]);
  const issue = (code: ValidationIssueCode, message: string, fixHint: string, details: Partial<ValidationIssue> = {}) => {
    issues.push({ id: `${code}-${issues.length + 1}`, code, severity: 'error', message, fixHint, ...details });
  };
  const hasEntry = !!story.startNodeId && graph.has(story.startNodeId);
  if (!hasEntry) issue('missing_entry', '剧情缺少有效的入口节点', '选择一个已有节点作为开场');
  for (const node of story.nodes) {
    const nodeId = node.id;
    if (node.role === 'ending') {
      ranges.set(nodeId, { nodeId, endingId: node.ending?.id ?? nodeId, endingTitle: node.ending?.title ?? node.title,
        endingKind: node.ending?.kind ?? 'neutral', reachable: false, pathCount: 0, variableRanges: {} });
    }
    const { assetPath, url, kind, durationMs, placeholderConfirmed } = node.media;
    if (assetPath) {
      if (!media.has(assetPath)) media.set(assetPath, []);
      media.get(assetPath)!.push(nodeId);
    }
    if (kind !== 'placeholder' && !assetPath?.trim() && !url?.trim()) {
      issue('missing_media', `${node.title} 缺少媒体`, '绑定分镜、视频或图片', { nodeId });
    } else if (kind === 'placeholder' && opts.strictMedia && !placeholderConfirmed) {
      issue('unconfirmed_placeholder', `${node.title} 尚未确认占位画面`, '替换素材或确认保留占位画面', { nodeId });
    }
    const outside = (time?: number) => time !== undefined && (time < 0 || time > durationMs);
    for (const event of node.events) {
      if (outside(event.triggerAtMs) || outside(event.endAtMs)) {
        issue('timing_out_of_bounds', `${event.label ?? event.id} 超出片段范围 0–${durationMs}ms`,
          '将事件移至片段内', { nodeId, eventId: event.id, autoFixable: true });
      }
    }
    if (outside(node.choiceTrigger?.triggerAtMs)) {
      issue('timing_out_of_bounds', `选择时点超出片段范围 0–${durationMs}ms`, '将选择时点移至片段内', { nodeId, autoFixable: true });
    }
    if (node.branchInteraction && node.choices.length) {
      const { actor, dropTarget } = node.branchInteraction;
      const choices = new Set(node.choices.map(choice => choice.id));
      if (actor && !onStage(actor.startX, actor.startY)) {
        issue('invalid_interaction', `「${node.title}」角色起点超出画面`, '将起点坐标调整到 0–100%', { nodeId });
      }
      if (dropTarget && !onStage(dropTarget.xPct, dropTarget.yPct)) {
        issue('invalid_interaction', `「${node.title}」拖放目标超出画面`, '将目标坐标调整到 0–100%', { nodeId });
      }
      for (const { choiceId, xPct, yPct, radiusPct } of node.branchInteraction.zones ?? []) {
        if (!choices.has(choiceId)) {
          issue('invalid_interaction', `「${node.title}」交互区域指向不存在的选项「${choiceId}」`, '重新绑定当前节点的选项', { nodeId, choiceId });
        }
        if (!onStage(xPct, yPct) || (radiusPct !== undefined && (!Number.isFinite(radiusPct) || radiusPct <= 0 || radiusPct > 45))) {
          issue('invalid_interaction', `「${node.title}」选项「${choiceId}」的交互区域无效`,
            '将坐标调整到 0–100%，半径应大于 0 且不超过 45%', { nodeId, choiceId });
        }
      }
      if ((node.branchInteraction.mode ?? story.defaultBranchMode) === 'character_walk') {
        const { actor: start, zones } = resolveBranchInteraction(story, node);
        for (const zone of zones) {
          if (Math.hypot(start.startX - zone.xPct, start.startY - zone.yPct) <= zone.radiusPct!) {
            issue('invalid_interaction', `「${node.title}」角色起点位于选项「${zone.choiceId}」的交互区域内`,
              '将角色起点移到交互区域外，避免自动触发选择', { nodeId, choiceId: zone.choiceId, severity: 'warning' });
          }
        }
      }
    }
  }
  const runtimeDeadEnds = new Set<string>();
  const search = explore(story, opts, state => {
    reachable.add(state.currentNodeId);
    const trace = state.trace.at(-1);
    if (trace) taken.add(keyFor(trace.fromNodeId, trace.trigger, trace.triggerId));
    const range = ranges.get(state.currentNodeId);
    if (range) includeEnding(range, state);
  }, deadNodeId => {
    runtimeDeadEnds.add(deadNodeId);
  });
  for (const node of story.nodes) {
    const nodeId = node.id;
    const edges = graph.get(nodeId)!;
    const complete = hasEntry && !search.budgetExceeded;
    if (complete && !reachable.has(nodeId)) {
      issue(node.role === 'ending' ? 'unreachable_ending' : 'unreachable_node',
        `从开场无法到达「${node.title}」`, '检查上游连线和变量条件', { nodeId });
    }
    if (node.role !== 'ending' && (!edges.some(edge => graph.has(edge.targetNodeId)) || (complete && runtimeDeadEnds.has(nodeId)))) {
      issue('dead_end', `「${node.title}」存在无有效出口的路径`, '连接下一幕、补充兜底分支或设为结局', { nodeId });
    }
    for (const edge of edges) {
      const { kind, targetNodeId, choiceId, branchId, eventId, condition, label } = edge;
      const key = [nodeId, kind, eventId, choiceId ?? branchId ?? targetNodeId].filter(part => part !== undefined).join(':');
      const diagnostic: StoryEdgeDiagnostic = { key, sourceNodeId: nodeId, targetNodeId, kind, label,
        status: kind === 'choice' || kind === 'sequential' ? 'valid' : 'hidden', issueCodes: [] };
      edgeDiagnostics.push(diagnostic);
      function fail(code: ValidationIssueCode, message: string, hint: string) {
        diagnostic.status = 'error';
        diagnostic.reason = message;
        diagnostic.issueCodes.push(code);
        issue(code, message, hint, { nodeId, edgeKey: key, choiceId, eventId });
      }
      if (!graph.has(targetNodeId)) {
        fail('dangling_target', `「${label ?? kind}」的目标 ${targetNodeId || '未设置'} 不存在`, '重新连接有效节点');
        continue;
      }
      if (roots.has(nodeId) && roots.get(nodeId) === roots.get(targetNodeId)) {
        fail('illegal_cycle', `从「${node.title}」出发可回到自身`, '断开循环连线，挑战重试请使用重试次数');
      }
      if (condition && complete && reachable.has(nodeId)
        && !taken.has(keyFor(nodeId, choiceId ? 'choice' : 'condition_route', choiceId ?? `${eventId}:${branchId}`))) {
        const clauses = condition.clauses.map(clause => `${clause.variableId} ${clause.op} ${clause.value}`);
        fail('unsatisfiable_condition', `所有可达状态均未命中「${label ?? branchId ?? choiceId}」的条件 ${clauses.join(condition.mode === 'all' ? ' 且 ' : ' 或 ')}`,
          '检查变量初值、上游奖励、限值与前序路由优先级');
      }
    }
  }
  const valid = !issues.some(item => item.severity === 'error') && !search.budgetExceeded;
  return { valid, publishable: valid, ...search, issues, edgeDiagnostics, reachableNodeIds: [...reachable],
    endingRanges: [...ranges.values()], stats: {
      totalNodes: story.nodes.length, endingCount: ranges.size, choiceCount: story.nodes.filter(node => node.choices.length).length,
      sharedMediaAssets: [...media].filter(([, ids]) => ids.length >= 2).map(([assetPath, nodeIds]) => ({ assetPath, nodeIds })),
    } };
}
