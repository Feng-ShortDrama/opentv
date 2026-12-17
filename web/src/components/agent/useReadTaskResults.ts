import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentTaskSummary } from '@shared/types';
import { api } from '@/api/client';

const STORAGE_KEY = 'opentv.agent.readTurnIds.v1';

function readStoredMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function key(task: AgentTaskSummary) {
  return `${task.projectId}:${task.id}`;
}

function cachedTurn(task: AgentTaskSummary, cache: Record<string, string>) {
  // Older clients keyed the cache only by session ID.
  return cache[key(task)] ?? cache[task.id];
}

export function useReadTaskResults(tasks: AgentTaskSummary[]) {
  const synced = useRef(new Map<string, string>());
  const [readMap, setReadMap] = useState<Record<string, string>>(() => readStoredMap());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setReadMap(readStoredMap());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const markRead = useCallback((task: AgentTaskSummary) => {
    const { projectId, id, lastTurnId: turn, state } = task;
    if (!turn || state === 'running' || state === 'waiting' || task.readTurnId === turn) return;
    const session = key(task);
    if (synced.current.get(session) === turn) return;
    synced.current.set(session, turn);
    const next = { ...readStoredMap(), [session]: turn };
    setReadMap(prev => prev[session] === turn ? prev : { ...prev, [session]: turn });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Disk persistence still works when browser storage is unavailable.
    }
    const retry = () => {
      if (synced.current.get(session) === turn) synced.current.delete(session);
    };
    void api.markAgentSessionRead(projectId, id, turn).then(({ ok }) => {
      if (!ok) retry();
    }, retry);
  }, []);

  useEffect(() => {
    // Remember disk receipts across metadata-only session updates from the live stream.
    const receipts: Record<string, string> = {};
    // Migrate only visible, matching turns. Never infer that an unknown result was read.
    for (const task of tasks) {
      if (!task.lastTurnId) continue;
      if (cachedTurn(task, readMap) === task.lastTurnId) markRead(task);
      else if (task.readTurnId === task.lastTurnId) receipts[key(task)] = task.lastTurnId;
    }
    if (Object.keys(receipts).length) setReadMap(prev => ({ ...prev, ...receipts }));
  }, [tasks, readMap, markRead]);

  const isUnread = useCallback(
    (task: AgentTaskSummary) => Boolean(task.lastTurnId && task.state !== 'running' &&
      task.readTurnId !== task.lastTurnId && cachedTurn(task, readMap) !== task.lastTurnId),
    [readMap],
  );

  return { markRead, isUnread };
}
