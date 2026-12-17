import { lazy, Suspense, useEffect, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { LazyStyle } from '../common/LazyStyle';
import { readOpenSkydivePrefs, subscribeOpenSkydivePrefs, voiceStorage, writeOpenSkydivePrefs } from './openSkydivePrefs';
import { matchesVoiceShortcut, VoiceDock } from './VoiceDock';
import voiceCss from '@/components/voice/voiceStyles';

const LazyVoiceCompanion = lazy(() => import('./VoiceCompanion').then(m => ({ default: m.VoiceCompanion })));

export default function VoiceLauncher() {
  const [prefs, setPrefs] = useState(readOpenSkydivePrefs);
  const [requested, setRequested] = useState<'expand' | 'listen' | 'temporary' | null>(
    !prefs.hidden && !prefs.collapsed ? 'expand' : null,
  );
  const exportOpen = useAppStore(s => s.modal?.kind === 'export');

  // Returning from a macOS permissions relaunch also works with a hidden orb.
  useEffect(() => {
    let target;
    try {
      target = voiceStorage().getItem('otv_relaunch_return');
    } catch {
      // fail-open: a restricted profile may disallow reading preferences.
      return;
    }
    if (target !== 'openskydive-settings' && target !== 'permissions') return;
    const timer = window.setTimeout(() => {
      try {
        voiceStorage().removeItem('otv_relaunch_return');
      } catch {
        // fail-open: still honor the return target on read-only storage.
      }
      useAppStore.getState().openSettings('openskydive');
    }, 450);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (requested) return;
    return subscribeOpenSkydivePrefs(next => {
      setPrefs(next);
      if (!next.hidden && !next.collapsed) setRequested(previous => previous ?? 'expand');
    });
  }, [requested]);

  useEffect(() => {
    if (requested || prefs.hidden) return;
    const onKey = (event: KeyboardEvent) => {
      if (!matchesVoiceShortcut(event)) return;
      event.preventDefault();
      setRequested('listen');
      writeOpenSkydivePrefs({ collapsed: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prefs.hidden, requested]);

  // Once activated the companion owns visibility, including active sessions.
  if (requested) return (
    <Suspense fallback={null}>
      <LazyVoiceCompanion startListening={requested === 'listen'} temporaryExpansion={requested === 'temporary'} />
    </Suspense>
  );
  if (prefs.hidden || exportOpen) return null;
  return (
    <>
      {voiceCss && <LazyStyle id="voice-companion" css={voiceCss} />}
      <VoiceDock compact onExpand={() => {
        const saved = writeOpenSkydivePrefs({ collapsed: false, hidden: false });
        // Read-only profiles can still expand the orb for this session.
        setRequested(saved.collapsed ? 'temporary' : 'expand');
      }} />
    </>
  );
}
