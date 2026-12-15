import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import type { canvasSaves } from '../store/canvasSaves';
import { confirmCanvasLeave, useAppStore } from '../store/useAppStore';

declare global {
  interface Window {
    flushCanvasSaves?: typeof canvasSaves.flushAll;
  }
}

export function useCanvasLeaveGuard() {
  const canvasSaves = useAppStore(s => s.canvasSaves);
  const hosted = useAppStore(s => !s.standalone);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname !== nextLocation.pathname && canvasSaves.hasUnsavedChanges(),
  );

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let cancelled = false;
    void confirmCanvasLeave().then(leave => {
      if (cancelled) return;
      if (leave) blocker.proceed();
      else blocker.reset();
    });
    return () => { cancelled = true; };
  }, [blocker]);

  useEffect(() => {
    if (hosted) return;
    window.flushCanvasSaves = canvasSaves.flushAll;
    window.addEventListener('beforeunload', canvasSaves.beforeUnload);
    return () => {
      delete window.flushCanvasSaves;
      window.removeEventListener('beforeunload', canvasSaves.beforeUnload);
    };
  }, [canvasSaves, hosted]);
}
