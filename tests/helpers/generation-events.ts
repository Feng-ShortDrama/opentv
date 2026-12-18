import assert from 'node:assert/strict';
import { waitForCondition, type startMockCollector } from './tracking-collector.ts';

type Events = Awaited<ReturnType<typeof startMockCollector>>['events'];

export async function nodeAttempts(events: Events, nodeType: string, count: number) {
  const finished = () => events.filter(e => e.event === 'generation_finished');
  await waitForCondition(() => finished().length >= count);
  const attempts = finished();
  const starts = events.filter(e => e.event === 'generation_started');
  assert.equal(starts.length, count);
  assert.equal(attempts.length, count);
  assert.ok(attempts.every(e => e.properties?.node_type === nodeType));
  const ids = starts.map(e => e.properties?.generation_id);
  assert.ok(ids.every(Boolean));
  assert.equal(new Set(ids).size, count);
  assert.deepEqual(attempts.map(e => e.properties?.generation_id).sort(), ids.sort());
  return attempts;
}

export function assertNoModelGeneration(p: Record<string, unknown>) {
  assert.equal(p.task_id, p.generation_id);
  assert.equal(p.model, 'unknown');
  assert.equal(p.model_provider, 'unknown');
  assert.equal(p.model_unknown_reason, 'no_model_required');
  assert.equal(p.model_provider_unknown_reason, 'no_model_required');
  assert.equal(p.estimated_cost_usd, 0);
  assert.equal(p.http_status, 0);
  assert.equal(p.requeue_429_count, 0);
  assert.equal([1, 2, 3, 4, 5].reduce((sum, i) => sum + Number(p['t' + i + '_ms']), 0), p.duration_ms);
}

export function assertExportPairs(events: Events, count: number, workId: string) {
  const starts = events.filter(e => e.event === 'export_started');
  const ends = events.filter(e => e.event === 'export_finished');
  assert.equal(starts.length, count);
  assert.equal(ends.length, count);
  assert.equal(new Set(starts.map(e => e.properties?.export_id)).size, count);
  for (const start of starts) {
    const id = start.properties?.export_id;
    assert.ok(id);
    assert.equal(start.properties?.work_id, workId);
    const end = ends.find(e => e.properties?.export_id === id);
    assert.ok(end);
    assert.equal(start.properties?.caller, end.properties?.caller);
  }
}

type Fact = Events[number] | undefined;

export function assertMcpFacts(events: Events, mcpWork: Fact, mcpGen: Fact, mcpExport: Fact, projectId: string, mcpProjectId: string) {
  const ids = new Set();
  for (const [fact, name] of [[mcpWork, 'opentv_create_project'], [mcpGen, 'opentv_run_node'],
    [mcpExport, 'opentv_export_project']] as const) {
    const call = events.find(e => e.event === 'tool_call_finished' && e.properties?.tool_name === name);
    assert.ok(call?.properties?.tool_call_id);
    ids.add(call.properties.tool_call_id);
    assert.equal(fact?.properties?.tool_call_id, call.properties.tool_call_id);
    assert.equal(fact?.properties?.tool_name, name);
    assert.equal(fact?.properties?.action_id, call.properties.action_id);
  }
  assert.equal(ids.size, 3);
  assert.equal(mcpWork?.properties?.work_id, mcpProjectId);
  assert.equal(mcpWork?.properties?.surface, 'external_mcp');
  assert.equal(mcpGen?.properties?.work_id, projectId);
  assert.equal(mcpGen?.properties?.run_scope, 'single_node');
  assert.equal(mcpExport?.properties?.work_id, mcpProjectId);
  assert.equal(mcpExport?.properties?.format, 'zip');
  assertExportPairs(events, 1, mcpProjectId);
}

export function assertProjectAction(events: Events, correlatedWork: Events[number]) {
  const blank = events.find(e => e.event === 'element_clicked' && e.properties?.trigger === 'projects_new_btn');
  assert.match(String(blank?.properties?.control_id), /^[a-f0-9]{12}$/);
  assert.ok(blank?.properties?.action_id);
  assert.equal(blank.properties.spm_d, blank.properties.control_id);
  assert.equal(blank.properties.spm, '99.' + blank.properties.spm_b + '.control.' + blank.properties.control_id);
  assert.equal(correlatedWork.properties?.action_id, blank.properties?.action_id);
  assert.equal(events.filter(e => e.event === 'element_clicked' &&
    e.properties?.action_id === blank.properties?.action_id).length, 1);
}

export async function checkFilterClick(page: import('puppeteer-core').Page, events: Events) {
  const filter = '.otv-filter-bar [role="tab"]';
  const control = await page.$eval(filter, el => el.getAttribute('data-otv-control'));
  assert.match(String(control), /^[a-f0-9]{12}$/);
  await page.click(filter);
  await waitForCondition(() => events.some(e => e.event === 'element_clicked' &&
    e.properties?.area === 'control' && e.properties?.control_id === control), 10_000);
}
