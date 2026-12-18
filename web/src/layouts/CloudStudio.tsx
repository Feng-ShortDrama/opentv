import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Button } from 'open-design-ui/button';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import type { AppEvent } from '@shared/types';
import { cloudEnabled, cloudScope } from '../api/cloud';
import { isApiMounted } from '../api/transport';
import { subscribeEvents } from '../api/sse';
import { getHost } from '../host';
import { buildWorkspacePath, parseWorkspacePath } from '../router/paths';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../store/useI18n';
import './cloud.css';

const OpenConversation = createContext(() => {});
export const useOpenConversation = () => useContext(OpenConversation);

export function CloudStudio() {
  const t = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const target = parseWorkspacePath(pathname);
  const project = useAppStore(s => s.activeProjectId);
  const canvas = useAppStore(s => s.activeCanvasId);
  const handle = useAppStore(s => s.handleAppEvent);
  const create = useAppStore(s => s.createProject);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<string[]>([]);
  const input = useRef<HTMLTextAreaElement>(null);
  const scope = cloudScope()!;
  const thread = useRef<{ id: string; projectId: string } | null>(null);

  // One workspace stream for the entire route tree. Neither the project URL
  // nor the collapse state owns the subscription.
  useEffect(() => {
    function receive(event: AppEvent) {
      if (scope.controller.signal.aborted) return;
      if (!event.type.startsWith('agent:')) return handle(event);
      if (!thread.current || event.sessionId !== thread.current.id || event.projectId !== thread.current.projectId) return;
      const delta = event.payload?.delta;
      if (event.type === 'agent:delta' && typeof delta === 'string') {
        setMessages(lines => [...lines.slice(0, -1), (lines.at(-1) ?? '') + delta]);
      }
      if (event.type === 'agent:done' || event.type === 'agent:error') setBusy(false);
    }
    const stop = subscribeEvents(receive);
    const off = isApiMounted() && getHost().subscribe('events@1', 'opentv:director.reply', value => {
      const event = value as AppEvent & { workspaceId: string };
      if (event?.workspaceId === scope.id && typeof event.type === 'string' && event.type.startsWith('agent:')) receive(event);
    });
    return () => { stop(); if (off) off(); };
  }, [scope, handle]);

  async function submit() {
    const prompt = draft.trim();
    if (!prompt || busy) return;
    setBusy(true);
    const { signal } = scope.controller;
    try {
      const created = !target ? await create({ name: prompt.slice(0, 40) }) : undefined;
      signal.throwIfAborted();
      const projectId = created?.id ?? project;
      const canvasId = created?.activeCanvasId ?? canvas;
      if (!projectId || !canvasId || useAppStore.getState().activeProjectId !== projectId) throw new Error();
      if (thread.current?.projectId !== projectId) {
        thread.current = { projectId, id: crypto.randomUUID() };
        setMessages([]);
      }
      const sessionId = thread.current.id;
      setMessages(lines => [...lines, prompt, '']);
      setDraft('');
      const state = useAppStore.getState();
      state.addNode('text', { data: { prompt } });
      if (created) void navigate(buildWorkspacePath(projectId, 'canvas', canvasId));
      await state.saveActiveCanvas(true);
      signal.throwIfAborted();
      if (state.canvasSaves.hasUnsavedChanges()) throw new Error();
      if (isApiMounted()) {
        const result = await getHost().invoke<{ delivered: number }>('events@1', 'publish', {
          topic: 'opentv:director.turn', payload: { workspaceId: scope.id, projectId, canvasId, sessionId, prompt },
        }, { signal });
        if (result.ok && result.data.delivered) return;
      }
      setMessages(lines => [...lines.slice(0, -1), t.cloud.saved]);
    } catch {
      if (!signal.aborted) {
        setDraft(prompt);
        useAppStore.getState().pushToast(t.cloud.failed, 'error');
      }
    }
    setBusy(false);
  }
  function focus() {
    setOpen(true);
    requestAnimationFrame(() => input.current?.focus());
  }
  const disabled = /^\/(settings|plugins|pricing|usage|skills)(\/|$)/.test(pathname) ||
    (pathname === '/remake' && !cloudEnabled('AdaptStudio')) ||
    (pathname === '/mcp-hub' && !cloudEnabled('RemoteMcp')) ||
    ((pathname === '/interactive' || target?.viewMode === 'interactive') && !cloudEnabled('InteractiveStudio'));
  return <OpenConversation.Provider value={focus}>
    <nav className="otv-cloud-nav" aria-label={t.cloud.studio}>
      <Button variant="ghost" onClick={() => void navigate('/')}>{t.cloud.studio}</Button>
      <Button variant="secondary" aria-expanded={open} onClick={() => open ? setOpen(false) : focus()}>{t.cloud.idea}</Button>
      {target && (['canvas', 'storyboard', 'interactive'] as const).map(view =>
        (view !== 'interactive' || cloudEnabled('InteractiveStudio')) &&
        <Button key={view} variant={target.viewMode === view ? 'primary' : 'ghost'}
          onClick={() => void navigate(buildWorkspacePath(target.projectId, view, target.canvasId))}>
          {view === 'interactive' ? t.cloud.branches : t.cloud[view]}
        </Button>)}
      <Button variant="ghost" onClick={() => void navigate('/projects')}>{t.app.projects}</Button>
      <Button variant="ghost" onClick={() => void navigate('/assets')}>{t.app.assets}</Button>
      {cloudEnabled('RemoteMcp') && <Button variant="ghost" onClick={() => void navigate('/mcp-hub')}>{t.app.mcp}</Button>}
    </nav>
    <div className="otv-cloud-body">
      {open && <section className="otv-cloud-thread">
        <div role="log">{messages.map((line, i) => <p key={i}>{line}</p>)}</div>
        <textarea ref={input} rows={4} placeholder={t.cloud.prompt} aria-label={t.cloud.prompt}
          value={draft} onChange={e => setDraft(e.target.value)} />
        <Button disabled={busy || !draft.trim()} onClick={() => void submit()}>{t.cloud.send}</Button>
      </section>}
      <div className="otv-cloud-stage">{disabled ? <Navigate replace to="/" /> : <Outlet />}</div>
    </div>
  </OpenConversation.Provider>;
}
