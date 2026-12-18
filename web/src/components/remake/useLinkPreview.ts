import { useEffect, useRef, useState } from 'react';
import { api, type AdaptLinkPreview, type AdaptLinkTool } from '../../api/client';
import { remakeErrorCode } from '../../api/remake';
import { requiresPlatformResolver } from '@shared/remake-link';

function release(id: string) {
  void api.releaseAdaptLink(id).catch(() => {
    // fail-open: The server expires unused receipts even when the tab closes during cleanup.
  });
}

export function useLinkPreview(link: string | null) {
  const [tool, setTool] = useState<AdaptLinkTool>();
  const [result, setResult] = useState<AdaptLinkPreview & { url: string }>();
  const [failure, setFailure] = useState<{ url: string; code: string }>();
  const [phase, setPhase] = useState<'install' | 'preview'>();
  const active = useRef<AbortController | null>(null);
  const receipt = useRef<string | null>(null);
  const hasLink = Boolean(link);
  const platform = Boolean(link && requiresPlatformResolver(new URL(link)));
  const preview = result?.url === link ? result : undefined;
  const error = failure?.url === link ? failure.code : undefined;
  const missing = (platform && tool?.available === false) || error === 'YT_DLP_REQUIRED';
  const installBytes = missing || error === 'INSTALL_FAILED' ? tool?.installBytes ?? 0 : 0;

  // Preflight capability only. Never download up to 500 MB on a keystroke or a restored draft.
  useEffect(() => {
    let current = true;
    if (hasLink) void api.adaptLinkTool().then(status => {
      if (current && !active.current) setTool(status);
    }).catch(() => {
      // fail-open: The preview request can still work without capability discovery.
    });
    return () => { current = false; };
  }, [hasLink]);

  useEffect(() => {
    setPhase(undefined);
    setResult(undefined);
    setFailure(undefined);
    return () => {
      active.current?.abort();
      active.current = null;
      const id = receipt.current;
      receipt.current = null;
      if (id) release(id);
    };
  }, [link]);

  const prepare = async () => {
    if (!link || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFailure(undefined);
    let installing = Boolean(installBytes);
    try {
      if (installing) {
        setPhase('install');
        const status = await api.installAdaptLinkTool();
        if (controller.signal.aborted) return;
        if (!status.available) throw new Error('Resolver not available');
        setTool(status);
        installing = false;
      }
      setPhase('preview');
      const data = await api.previewAdaptLink(link, controller.signal);
      if (controller.signal.aborted) {
        release(data.id);
        return;
      }
      receipt.current = data.id;
      setResult({ ...data, url: link });
    } catch (err) {
      if (!controller.signal.aborted) {
        const code = installing ? 'INSTALL_FAILED' : remakeErrorCode(err) ?? 'DOWNLOAD_FAILED';
        setFailure({ url: link, code });
        if (code === 'YT_DLP_REQUIRED') {
          void api.adaptLinkTool().then(status => {
            if (!controller.signal.aborted) setTool(status);
          }).catch(() => {
            // fail-open: Keep the upload fallback if the desktop installer is unavailable.
          });
        }
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPhase(undefined);
      }
    }
  };

  const consume = () => {
    receipt.current = null;
    setResult(undefined);
    return preview?.id;
  };
  return { phase, prepare, preview, consume, installBytes, error: error ?? (missing && !installBytes ? 'YT_DLP_REQUIRED' : undefined) };
}
