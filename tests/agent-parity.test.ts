import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  buildUnifiedDiffPreview,
  classifyAgentTool,
  countUnifiedDiffStats,
  extractChoiceCardFromText,
  hasStreamingChoiceCardFence,
  matchSupportedReasoning,
  stripStreamingChoiceCardFence,
  summarizeChoiceCardSelections,
} from '../shared/agent-utils.ts';
import { AgentRuntime } from '../server/agents/runtime.ts';
import { createServer } from '../server/index.ts';
import { ProjectStore, writeJsonAtomic } from '../server/projects/store.ts';
import { ProviderService } from '../server/providers/store.ts';

describe('OpenTV Super Agent Parity Tests', () => {
  const tempDirs: string[] = [];

  async function makeTempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  after(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('classifies OpenTV MCP/native, command_execution, file_change, and read-only tools', () => {
    const mcpAdd = classifyAgentTool('mcp__opentv__opentv_add_node', {
      type: 'image',
      title: '分镜一首帧',
    });
    assert.equal(mcpAdd.category, 'canvas');
    assert.equal(mcpAdd.readOnly, false);
    assert.equal(classifyAgentTool('mcp__opentv_session__opentv_add_node', {}).category, 'canvas');
    assert.equal(classifyAgentTool('opentv_session.opentv_get_canvas', {}).readOnly, true);

    const nativeCreate = classifyAgentTool('create_canvas_node', {
      type: 'video',
      title: '分镜一视频',
    });
    assert.equal(nativeCreate.category, 'canvas');

    const cmd = classifyAgentTool('command_execution', { command: 'ffmpeg -version' });
    assert.equal(cmd.category, 'command');
    assert.equal(cmd.command, 'ffmpeg -version');
    assert.notEqual(cmd.label, 'command_execution');

    const fileEdit = classifyAgentTool('edit_file', { Path: 'assets/scripts/scene1.md' });
    assert.equal(fileEdit.category, 'file_edit');
    assert.equal(fileEdit.files?.[0]?.path, 'assets/scripts/scene1.md');

    const readOp = classifyAgentTool('read_file', { Path: 'project.json' });
    assert.equal(readOp.category, 'file_read');
    assert.equal(readOp.readOnly, true);
  });

  it('computes unified diff previews, stats, reasoning matches, and ChoiceCard extraction', () => {
    const diff = buildUnifiedDiffPreview('line1\nline2', 'line1\nline2-edited\nline3');
    assert.ok(diff.addedLines >= 1);
    assert.ok(diff.removedLines >= 1);
    assert.ok(diff.diffPreview.includes('+line2-edited'));
    const recounted = countUnifiedDiffStats(diff.diffPreview);
    assert.equal(recounted.addedLines, diff.addedLines);

    assert.equal(matchSupportedReasoning(['low', 'medium', 'high', 'xhigh'], 'extra'), 'xhigh');
    assert.equal(matchSupportedReasoning(['low', 'high'], 'none'), null);

    const streamingRaw = '好的，请选择：\n```opentv-choice-card\n{"title":"风格"';
    assert.equal(hasStreamingChoiceCardFence(streamingRaw), true);
    assert.equal(stripStreamingChoiceCardFence(streamingRaw), '好的，请选择：');

    const fullReply = `请确认制作方案：
\`\`\`opentv-choice-card
{
  "title": "画风确认",
  "groups": [
    {
      "id": "style",
      "label": "画面风格",
      "selectionMode": "single",
      "defaultOptionIds": ["cyber"],
      "options": [
        { "id": "cyber", "label": "赛博长安" },
        { "id": "ink", "label": "水墨丹青" }
      ]
    }
  ]
}
\`\`\``;
    const extracted = extractChoiceCardFromText(fullReply);
    assert.ok(extracted.choiceCard);
    assert.equal(extracted.choiceCard?.title, '画风确认');
    assert.equal(extracted.text, '请确认制作方案：');
    const summary = summarizeChoiceCardSelections(extracted.choiceCard!, { style: ['cyber'] });
    assert.equal(summary[0]?.optionLabels[0], '赛博长安');
  });

  it('supports session CRUD, engine-switch digest, orphan recovery, queue, compact, export, feedback, @entity mentions & file reads', async () => {
    const projectsRoot = await makeTempDir('opentv-parity-proj-');
    const cfgDir = await makeTempDir('opentv-parity-cfg-');
    const store = new ProjectStore(projectsRoot);
    const providers = new ProviderService(path.join(cfgDir, 'config.json'));
    const runtime = new AgentRuntime({ projectStore: store, providers });

    const { project, canvas } = await store.createProject({ name: 'Parity Drama' });
    await store.updateProject(project.id, {
      entities: [
        {
          id: 'ent-hero',
          name: '沈星',
          kind: 'character',
          description: '身着青色机甲风衣的女侠',
          visualPrompt: 'young female cyberpunk martial artist in cyan coat',
        },
      ],
    });
    await mkdir(path.join(project.rootDir, 'assets', 'scripts'), { recursive: true });
    await writeFile(path.join(project.rootDir, 'assets', 'scripts', 'ep1.md'), '第一幕\n长安夜雨\n第三行', 'utf8');

    // 1. Mention resolution (@entity: & inline @model:)
    const resolved = await runtime.resolveMentions(
      project.id,
      canvas.id,
      '让 @entity:ent-hero 登场，使用 @model:minimax/h3-developer/image-to-video',
      [{ kind: 'entity', id: 'ent-hero', label: '沈星', value: '@entity:ent-hero' }],
    );
    assert.ok(resolved.contextLines.some((l) => l.includes('沈星') && l.includes('cyberpunk')));
    assert.ok(resolved.preferredMediaModels.some((m) => m.includes('minimax/h3-developer/image-to-video')));

    // 2. Session create, pin, rename, engine switch digest
    const sess = await runtime.createSession(project.id, {
      agentId: 'codex',
      modelId: 'gpt-5',
      reasoning: 'medium',
      canvasId: canvas.id,
    });
    assert.equal(sess.agentId, 'codex');

    sess.messages.push(
      { id: 'u1', role: 'user', content: '设计一个片头', createdAt: new Date().toISOString() },
      { id: 'a1', role: 'assistant', content: '已完成片头分镜', createdAt: new Date().toISOString() },
    );
    sess.threadId = 'codex-thread-xyz';
    await runtime.saveSession(sess);

    const switched = await runtime.updateSession(project.id, sess.id, {
      title: '赛博片头制作',
      pinned: true,
      agentId: 'claude',
    });
    assert.ok(switched);
    assert.equal(switched?.title, '赛博片头制作');
    assert.equal(switched?.pinned, true);
    assert.equal(switched?.threadId, undefined);
    assert.ok(switched?.engineSwitchHistory?.includes('已完成片头分镜'));

    // 3. Queue CRUD + compact + export + feedback + task summaries
    await runtime.enqueueMessage(project.id, sess.id, { content: '排队指令 1' });
    const withQueue = await runtime.getSession(project.id, sess.id);
    const qId = withQueue?.queuedMessages?.[0]?.id;
    assert.ok(qId);

    const updatedQueue = await runtime.updateQueuedMessage(project.id, sess.id, qId!, '排队指令 1（已修改）');
    assert.equal(updatedQueue?.queuedMessages?.[0]?.content, '排队指令 1（已修改）');

    await runtime.deleteQueuedMessage(project.id, sess.id, qId!);
    const afterDelQueue = await runtime.getSession(project.id, sess.id);
    assert.equal(afterDelQueue?.queuedMessages?.length, 0);

    const rated = await runtime.rateTurn(project.id, sess.id, 'a1', {
      rating: 'positive',
      reasons: ['结果准确'],
    });
    assert.equal(rated?.turnFeedback?.['a1']?.rating, 'positive');

    const md = await runtime.exportSessionMarkdown(project.id, sess.id);
    assert.ok(md && md.includes('# 赛博片头制作') && md.includes('已完成片头分镜'));

    const compacted = await runtime.compactSession(project.id, sess.id);
    assert.ok(compacted?.compactedSummary);

    const tasks = await runtime.listAllTaskSummaries();
    assert.ok(tasks.some((t) => t.id === sess.id && t.projectName === 'Parity Drama'));

    // 4. Orphan `running` recovery on load
    const orphanSess = await runtime.createSession(project.id, { agentId: 'opentv-native' });
    orphanSess.state = 'running';
    orphanSess.messages.push({
      id: 'tool:c1',
      role: 'tool',
      content: 'running',
      createdAt: new Date().toISOString(),
      toolEvent: {
        callId: 'c1',
        tool: 'read_canvas_file',
        label: 'Read',
        status: 'running',
        startedAt: Date.now(),
      },
    });
    await writeJsonAtomic(
      path.join(project.rootDir, 'agent', 'sessions', `${orphanSess.id}.json`),
      orphanSess,
    );
    const recovered = await runtime.getSession(project.id, orphanSess.id);
    assert.equal(recovered?.state, 'cancelled');
    assert.equal(recovered?.errorCode, 'PROCESS_EXITED');
    assert.equal(recovered?.messages[0]?.toolEvent?.status, 'failed');

    // 5. File read & path traversal guard
    const fileRes = await runtime.readProjectFileContent(project.id, 'assets/scripts/ep1.md');
    assert.ok(fileRes.content.includes('长安夜雨'));
    await assert.rejects(() => runtime.readProjectFileContent(project.id, '../project.json'));

    // 6. Delete session
    const deleted = await runtime.deleteSession(project.id, orphanSess.id);
    assert.equal(deleted, true);
    assert.equal(await runtime.getSession(project.id, orphanSess.id), null);
  });

  it('serves agent parity HTTP routes and protects /files/content against path traversal', async () => {
    const projectsDir = await makeTempDir('opentv-http-parity-proj-');
    const cfgDir = await makeTempDir('opentv-http-parity-cfg-');

    const handle = await createServer({
      port: 0,
      host: '127.0.0.1',
      projectsDir,
      configPath: path.join(cfgDir, 'config.json'),
      enableWatcher: false,
    });
    const info = await handle.listen(0, '127.0.0.1');
    const baseUrl = info.url;

    try {
      const { project } = await handle.store.createProject({ name: 'HTTP Parity Project' });
      await mkdir(path.join(project.rootDir, 'assets', 'scripts'), { recursive: true });
      await writeFile(path.join(project.rootDir, 'assets', 'scripts', 'notes.md'), '# Note\nhello', 'utf8');

      const createSessRes = await fetch(`${baseUrl}/api/projects/${project.id}/agent/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: 'opentv-native', reasoning: 'medium' }),
      });
      assert.equal(createSessRes.status, 201);
      const { session: sess } = (await createSessRes.json()) as { session: { id: string } };

      const patchRes = await fetch(`${baseUrl}/api/projects/${project.id}/agent/sessions/${sess.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'HTTP Renamed', pinned: true }),
      });
      assert.equal(patchRes.status, 200);
      const patchJson = (await patchRes.json()) as { session: { title: string; pinned: boolean } };
      assert.equal(patchJson.session.title, 'HTTP Renamed');
      assert.equal(patchJson.session.pinned, true);

      const tasksRes = await fetch(`${baseUrl}/api/agent/tasks`);
      assert.equal(tasksRes.status, 200);
      const tasksJson = (await tasksRes.json()) as { tasks: Array<{ id: string }> };
      assert.ok(tasksJson.tasks.some((t) => t.id === sess.id));

      const qPost = await fetch(`${baseUrl}/api/projects/${project.id}/agent/sessions/${sess.id}/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'queued step' }),
      });
      assert.equal(qPost.status, 200);
      const qJson = (await qPost.json()) as { session: { queuedMessages: Array<{ id: string }> } };
      const qid = qJson.session.queuedMessages[0]?.id;
      assert.ok(qid);

      const qPatch = await fetch(`${baseUrl}/api/projects/${project.id}/agent/sessions/${sess.id}/queue/${qid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'edited queued step' }),
      });
      assert.equal(qPatch.status, 200);

      const qDel = await fetch(`${baseUrl}/api/projects/${project.id}/agent/sessions/${sess.id}/queue/${qid}`, {
        method: 'DELETE',
      });
      assert.equal(qDel.status, 200);

      const fbRes = await fetch(`${baseUrl}/api/projects/${project.id}/agent/sessions/${sess.id}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: 'm-1', rating: 'positive', reasons: ['Good'] }),
      });
      assert.equal(fbRes.status, 200);

      const expRes = await fetch(`${baseUrl}/api/projects/${project.id}/agent/sessions/${sess.id}/export`);
      assert.equal(expRes.status, 200);
      assert.ok((expRes.headers.get('content-type') || '').includes('text/markdown'));
      const md = await expRes.text();
      assert.ok(md.includes('# HTTP Renamed'));

      const okFileRes = await fetch(
        `${baseUrl}/api/projects/${project.id}/files/content?path=${encodeURIComponent('assets/scripts/notes.md')}`,
      );
      assert.equal(okFileRes.status, 200);
      const okFileJson = (await okFileRes.json()) as { content: string };
      assert.ok(okFileJson.content.includes('# Note'));

      const travRes = await fetch(
        `${baseUrl}/api/projects/${project.id}/files/content?path=${encodeURIComponent('../../etc/passwd')}`,
      );
      assert.equal(travRes.status, 403);
    } finally {
      await handle.close();
    }
  });
});
