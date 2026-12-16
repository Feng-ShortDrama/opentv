import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  classifyAgentTool,
  describeAgentApproval,
  formatAgentToolSummary,
  isInternalAgentToolName,
  localizeAgentToolLabel,
} from '../shared/agent-utils.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('Agent UX polish: plain-language approvals & tool summaries', () => {
  it('hides internal tool names and English schema descriptions from main approval copy and moves them to technicalDetail', () => {
    const rawSchema =
      'Node charSheet · Execute a single canvas node (text/director/image/video/audio/editor) and save generated assets locally.';
    const display = describeAgentApproval(
      {
        kind: 'tool',
        tool: 'opentv_run_node',
        target: 'opentv_run_node',
        title: 'opentv_run_node',
        summary: rawSchema,
        detail: rawSchema,
      },
      true,
    );

    assert.equal(display.heading, '生成节点素材');
    assert.equal(display.target, 'charSheet');
    assert.ok(!display.summary.includes('opentv_run_node'));
    assert.ok(!display.summary.includes('Execute a single canvas node'));
    assert.match(display.summary, /charSheet/);
    assert.ok(display.technicalDetail?.includes('opentv_run_node'));
    assert.ok(display.technicalDetail?.includes('Execute a single canvas node'));
  });

  it('recognizes internal OpenTV tool identifiers and never leaks them as approval target', () => {
    assert.equal(isInternalAgentToolName('opentv_run_node'), true);
    assert.equal(isInternalAgentToolName('mcp_opentv_run_workflow'), true);
    assert.equal(isInternalAgentToolName('charSheet'), false);

    const fallback = describeAgentApproval(
      {
        kind: 'tool',
        target: 'opentv_custom_action',
        title: 'opentv_custom_action',
        summary: 'Execute a custom operation on canvas.',
        detail: 'Execute a custom operation on canvas.',
      },
      true,
    );
    assert.equal(fallback.heading, '确认执行操作');
    assert.equal(fallback.target, undefined);
    assert.ok(!fallback.summary.includes('Execute a custom'));
    assert.ok(fallback.technicalDetail?.includes('opentv_custom_action'));
  });

  it('formats common tool JSON summaries into concise human text and strips raw/truncated JSON', () => {
    assert.equal(
      formatAgentToolSummary(
        { tool: 'opentv_create_story_entity', summary: '{"id":"ent-10ce67","name":"凌霜"}' },
        true,
      ),
      '凌霜',
    );
    assert.equal(
      formatAgentToolSummary(
        { tool: 'opentv_create_story_entity', summary: '{"id":"ent-10ce67","name":"凌...' },
        true,
      ),
      undefined,
    );
    assert.equal(
      formatAgentToolSummary(
        {
          tool: 'opentv_batch_build_workflow',
          summary: '{"canvas":{"schemaVersion":1,"nodes":[1,2,3],"edges":[1,2]}}',
        },
        true,
      ),
      '3 个节点 · 2 条连线',
    );
    assert.equal(
      formatAgentToolSummary(
        { tool: 'opentv_batch_build_workflow', summary: '{"canvas":{"schemaVersi...' },
        true,
      ),
      undefined,
    );
    assert.equal(
      formatAgentToolSummary(
        { tool: 'opentv_update_plan', summary: '{"ok":true,"count":7}' },
        true,
      ),
      '7 项计划',
    );
    assert.equal(
      formatAgentToolSummary(
        { tool: 'opentv_write_canvas_file', summary: '{"relativePath":"assets/script.md"}' },
        true,
      ),
      'assets/script.md',
    );
    assert.equal(
      formatAgentToolSummary(
        { tool: 'opentv_write_canvas_file', summary: '{"relativePath":"assets/s...' },
        true,
      ),
      undefined,
    );
    assert.equal(
      formatAgentToolSummary({ tool: 'opentv_update_node', summary: '{"ok":true}' }, true),
      undefined,
    );
    assert.equal(
      formatAgentToolSummary({ tool: 'opentv_run_node', summary: 'charSheet' }, true),
      'charSheet',
    );
  });

  it('classifies and localizes opentv_write_canvas_file cleanly', () => {
    const classified = classifyAgentTool('opentv_write_canvas_file', { relativePath: 'assets/ep1.md' });
    assert.equal(classified.label, 'Wrote ep1.md');
    assert.equal(localizeAgentToolLabel(classified.label, true), '写入 ep1.md');
    assert.equal(localizeAgentToolLabel('opentv write canvas file', true), '写入画布脚本');
  });
});

describe('UI copy, ordering, and cold-start regressions', () => {
  it('renders running job count badge before the "个任务运行中" label in CanvasSubBar', async () => {
    const src = await readFile(path.join(REPO_ROOT, 'web/src/components/chrome/CanvasSubBar.tsx'), 'utf8');
    const badgeIdx = src.indexOf('<Badge count={totalRunningCount}');
    const labelIdx = src.indexOf('t.workspace.runningJobs');
    assert.ok(badgeIdx > 0 && labelIdx > 0, 'Expected running jobs badge and label in CanvasSubBar.tsx');
    assert.ok(badgeIdx < labelIdx, 'Count badge must render before runningJobs label');
  });

  it('uses creator-friendly export toast copy without FFmpeg jargon', async () => {
    const src = await readFile(path.join(REPO_ROOT, 'web/src/store/useAppStore.ts'), 'utf8');
    assert.ok(!src.includes('FFmpeg 成片合成完成'));
    assert.ok(src.includes("'成片合成完成'"));
    assert.ok(src.includes("'Video export complete'"));
  });

  it('shows connectModels instead of localKeys in HomeShell when signed out without BYOK keys', async () => {
    const src = await readFile(path.join(REPO_ROOT, 'web/src/components/home/HomeShell.tsx'), 'utf8');
    assert.ok(src.includes('hasLocalByokKey'));
    assert.ok(src.includes('t.app.connectModels'));
  });

  it('guards cold-start model loading state before showing no-models messages', async () => {
    for (const relPath of [
      'web/src/components/agent/AgentModelPicker.tsx',
      'web/src/components/home/HomeView.tsx',
      'web/src/components/agent/AgentPanel.tsx',
    ]) {
      const src = await readFile(path.join(REPO_ROOT, relPath), 'utf8');
      assert.ok(src.includes('modelsLoading'), `${relPath} should track modelsLoading`);
      assert.ok(src.includes('正在加载模型…'), `${relPath} should show zh loading copy`);
      assert.ok(src.includes('Loading models…'), `${relPath} should show en loading copy`);
    }
  });
});
