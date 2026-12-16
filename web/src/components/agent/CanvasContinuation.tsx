import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from 'open-design-ui/button';
import type { AgentCanvasReceipt, AgentMessage, AgentSession, CanvasDocument } from '@shared/types';
import { api } from '@/api/client';
import { buildWorkspacePath } from '@/router/paths';
import { canvasKey, useAppStore } from '@/store/useAppStore';

export type CanvasTask = {
  text: string;
  revision: string;
  source: string;
  filled?: boolean;
};

// References have project and canvas semantics. Do not turn text copied from another
// conversation into model, entity, file or node references in this one.
function plainTask(message: AgentMessage) {
  let text = message.content;
  for (const mention of message.mentions ?? []) {
    if (mention.value) text = text.replaceAll(mention.value, '');
  }
  for (const attachment of message.attachments ?? []) {
    if (attachment.relativePath) text = text.replaceAll(attachment.relativePath, '');
  }
  return text.replace(/@(?:node|entity|model|file|asset):[\w./:-]+/gi, '').trim();
}

function changesLabel(receipt: AgentCanvasReceipt, zh: boolean) {
  const labels = zh
    ? { added: '新增节点', updated: '修改节点', deleted: '删除节点', connected: '新增连线', disconnected: '断开连线' }
    : { added: 'Added nodes', updated: 'Updated nodes', deleted: 'Removed nodes', connected: 'Added edges', disconnected: 'Removed edges' };
  return (Object.keys(labels) as (keyof typeof labels)[]).map(key => {
    const ids = receipt.changes?.[key];
    if (!ids?.length) return '';
    return labels[key] + ' ' + ids.length + ' (' + ids.slice(0, 3).join(', ') + (ids.length > 3 ? '…' : '') + ')';
  }).filter(Boolean).join(' · ') || (zh ? '节点和连线未改变' : 'No node or edge changes');
}

export function CanvasContinuation({ canvas, session, task, setTask, fill, zh }: {
  canvas: CanvasDocument;
  session: AgentSession | null;
  task?: CanvasTask;
  setTask: (key: string, task?: CanvasTask) => void;
  fill: (text: string) => void;
  zh: boolean;
}) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState<string>();
  const [dismissed, setDismissed] = useState<string>();
  const [issue, setIssue] = useState<{ key: string; reason: 'changed' | 'missing' }>();
  const [busy, setBusy] = useState(false);
  const [reviewed, setReviewed] = useState<{ messageId: string; revision: string; nodeCount: number; edgeCount: number }>();
  const { projectId, id } = canvas;
  const key = canvasKey(projectId, id);
  const message = session?.messages.findLast(item => item.role === 'user');
  const receipt = message && dismissed !== message.id ? message.canvasReceipt : undefined;
  const active = () => {
    const state = useAppStore.getState();
    return state.activeProjectId === projectId && state.activeCanvasId === id;
  };
  const issueKey = task ? key : message?.id;
  const error = issue?.key === issueKey ? issue?.reason : undefined;
  const changed = task && task.revision !== canvas.revision;

  async function checkTarget(refresh = false) {
    if (busy || !issueKey) return;
    setBusy(true);
    const state = useAppStore.getState();
    try {
      if (task) {
        const result = await state.openCanvas(projectId, id);
        if (!active() || result.stale) return;
        if (!result.ok || !result.canvas?.revision) throw new Error('Canvas unavailable');
        setTask(key, { ...task, revision: result.canvas.revision });
        setPreview(undefined);
      } else if (message && receipt?.kind === 'created') {
        const target = await api.getCanvas(projectId, receipt.canvasId);
        if (!active() || target.id !== receipt.canvasId || !target.revision) return;
        const expected = reviewed?.messageId === message.id ? reviewed.revision : receipt.revision;
        if (refresh) {
          setReviewed({ messageId: message.id, revision: target.revision, nodeCount: target.nodes.length, edgeCount: target.edges.length });
        } else if (target.revision !== expected) {
          setIssue({ key: issueKey, reason: 'changed' });
          return;
        } else {
          await state.refreshProjects();
          if (!active()) return;
          await state.createSession(projectId, { canvasId: target.id, mode: 'canvas-only' });
          if (!active()) return;
          const text = plainTask(message);
          if (text) setTask(canvasKey(projectId, target.id), { text, revision: target.revision, source: canvas.name });
          setPreview(undefined);
          void navigate(buildWorkspacePath(projectId, 'canvas', target.id));
        }
      }
      setIssue(undefined);
    } catch {
      if (active()) setIssue({ key: issueKey, reason: 'missing' });
    } finally {
      setBusy(false);
    }
  }

  if (!receipt && !task) return null;
  const dismiss = () => {
    if (task) setTask(key);
    else setDismissed(message?.id);
    setIssue(undefined);
    setPreview(undefined);
  };
  return (
    <div className="otv-agent-continuation" data-testid="canvas-continuation">
      {error || changed ? (
        <>
          <span role="status">{error === 'missing'
            ? (zh ? '无法打开目标画布，可能已删除。任务文字已保留。' : 'Canvas unavailable or deleted. Your task is saved.')
            : (zh ? '画布已更新，任务文字已保留。请重新读取后核对。' : 'Canvas changed. Your task is saved. Reload and review it.')}</span>
          <div>
            {!task?.filled && <Button size="xs" variant="plain" type="button" onClick={dismiss}>{zh ? '取消' : 'Cancel'}</Button>}
            <Button size="xs" variant="secondary" type="button" loading={busy} onClick={() => void checkTarget(true)}>{zh ? '重新读取' : 'Reload'}</Button>
          </div>
        </>
      ) : task ? (
        <>
          <span>{task.filled ? (zh ? '已填入，等待你发送' : 'Draft ready. Send when ready.')
            : zh ? `来自「${task.source}」的任务 · 仅文字` : `Task from ${task.source} · Text only`}</span>
          {preview === key && <div className="otv-agent-task-preview">{task.text}</div>}
          <div>
            {!task.filled && <Button size="xs" variant="plain" type="button" onClick={dismiss}>{zh ? '关闭' : 'Close'}</Button>}
            {task.filled ? (
              <Button size="xs" variant="secondary" type="button" loading={busy} onClick={() => void checkTarget(true)}>{zh ? '重新读取' : 'Reload'}</Button>
            ) : preview === key ? (
              <Button size="xs" variant="primary" type="button" data-testid="insert-task" onClick={() => {
                fill(task.text);
                setTask(key, { ...task, filled: true });
                setPreview(undefined);
              }}>{zh ? '确认填入' : 'Insert text'}</Button>
            ) : (
              <Button size="xs" variant="secondary" type="button" data-testid="preview-task" onClick={() => setPreview(key)}>{zh ? '预览任务' : 'Preview task'}</Button>
            )}
          </div>
        </>
      ) : receipt?.kind === 'created' ? (
        <>
          <span>{zh ? `已创建「${receipt.name}」，尚未生成。进入后仅能修改画布。` : `Created ${receipt.name}. No media generated. Opens in canvas-only mode.`}</span>
          {reviewed && reviewed.messageId === message?.id && (
            <span>{zh ? `已重读 · ${reviewed.nodeCount} 个节点，${reviewed.edgeCount} 条连线` : `Reloaded · ${reviewed.nodeCount} nodes, ${reviewed.edgeCount} edges`}</span>
          )}
          <div>
            <Button type="button" size="xs" variant="plain" disabled={busy} onClick={dismiss}>{zh ? `留在${canvas.name}` : `Stay in ${canvas.name}`}</Button>
            <Button type="button" size="xs" variant="primary" loading={busy} data-testid="enter-created-canvas" onClick={() => void checkTarget()}>
              {zh ? '进入新画布' : 'Open canvas'}
            </Button>
          </div>
        </>
      ) : receipt && (
        <>
          <span>{receipt.name} · {changesLabel(receipt, zh)}</span>
          <Button type="button" size="xs" variant="plain" onClick={dismiss}>{zh ? '关闭' : 'Close'}</Button>
        </>
      )}
    </div>
  );
}
