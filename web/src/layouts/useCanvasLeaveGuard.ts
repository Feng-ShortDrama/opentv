import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import { canvasSaves, hasUnsavedChanges } from '../store/canvasSaves';
import { confirmCanvasLeave } from '../store/useAppStore';

declare global {
  interface Window {
    flushCanvasSaves?: typeof canvasSaves.flushAll;
  }
}

export function useCanvasLeaveGuard() {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname !== nextLocation.pathname && hasUnsavedChanges(),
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
    window.flushCanvasSaves = canvasSaves.flushAll;
    window.addEventListener('beforeunload', canvasSaves.beforeUnload);
    return () => {
      delete window.flushCanvasSaves;
      window.removeEventListener('beforeunload', canvasSaves.beforeUnload);
    };
  }, []);
}
