import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';

type Result = { state: 'idle' | 'busy' | 'unavailable'; resume: () => void };

export async function quiesce(child: ChildProcess | null, interrupt: boolean): Promise<Result> {
  const id = randomUUID();
  const resume = () => {
    if (child?.connected) child.send({ type: 'opentv:resume', id }, error => {
      if (error) console.warn('Sidecar resume unavailable');
    });
  };
  if (!child?.connected) return { state: 'unavailable', resume };
  return new Promise(resolve => {
    function finish(state: Result['state']) {
      clearTimeout(timer);
      child!.off('message', message);
      child!.off('disconnect', unavailable);
      // IPC is ordered, so a late successful pause is undone even if its ACK timed out.
      if (state === 'unavailable' && !interrupt) resume();
      resolve({ state, resume });
    }
    function unavailable() { finish('unavailable'); }
    function message(reply: { type?: string; id?: string; idle?: boolean } | null) {
      if (reply?.type !== 'opentv:quiesce' || reply.id !== id) return;
      finish(reply.idle === true ? 'idle' : 'busy');
    }
    const timer = setTimeout(unavailable, 3000);
    child.on('message', message);
    child.once('disconnect', unavailable);
    child.send({ type: 'opentv:quiesce', id, interrupt }, error => { if (error) unavailable(); });
  });
}
