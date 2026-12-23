import { useState } from 'react';
import { Button } from 'open-design-ui/button';
import RiArrowRightUpLine from 'open-design-ui/icons/arrow-right-up-line';
import { safeAuthorizationUrl } from '../../../../shared/account-login.ts';
import { loginNeedsCheck } from '../../store/login-poll';
import { useAppStore } from '../../store/useAppStore';
import { useI18n } from '../../store/useI18n';

function CopyLink({ url, authorize }: { url: string; authorize: (action?: () => void) => boolean }) {
  const t = useI18n().login;
  const [result, setResult] = useState<'copy' | 'copied' | 'copyFailed'>('copy');
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setResult('copied');
    } catch {
      setResult('copyFailed');
    }
  }
  return (
    <>
      {result === 'copyFailed' && (
        <label className="otv-login-copy-fallback">
          <span role="alert">{t.copyFailed}</span>
          <input className="otv-input" readOnly value={url} onFocus={event => event.currentTarget.select()}
            onClick={event => event.currentTarget.select()}
            onCopy={event => { if (!authorize()) event.preventDefault(); }}
            onDragStart={event => event.preventDefault()} />
        </label>
      )}
      <Button size="sm" variant="secondary" data-testid="login-copy" onClick={() => authorize(copy)}>
        {result === 'copied' ? t.copied : t.copy}
      </Button>
    </>
  );
}

export function LoginNotice() {
  const notice = useAppStore(s => s.loginNotice);
  const account = useAppStore(s => s.accountStatus);
  const t = useI18n().login;
  const cancel = useAppStore(s => s.cancelLogin);
  const retry = useAppStore(s => s.retryLogin);
  const dismiss = useAppStore(s => s.dismissLoginNotice);
  if (!notice) return null;
  const pending = notice === 'pending';
  const url = pending ? safeAuthorizationUrl(account?.authUrl) : undefined;
  function authorize(action?: () => void) {
    const state = useAppStore.getState();
    if (!account || state.accountStatus !== account || state.loginNotice !== 'pending') return false;
    if (loginNeedsCheck(account)) {
      const started = performance.now();
      const wall = Date.now();
      void state.refreshAccount(true, { skipModels: true, fromOtherTab: true }).then(fresh => {
        const current = useAppStore.getState();
        // A response produced before suspend can arrive after the link expires.
        const elapsed = Math.max(performance.now() - started, Date.now() - wall);
        if (fresh && elapsed < (fresh.loginRemainingMs ?? 0) && fresh !== account && current.accountStatus === fresh && current.loginNotice === 'pending' &&
            fresh.loginPending && fresh.loginId === account.loginId && fresh.authUrl === account.authUrl) action?.();
      });
      return false;
    }
    action?.();
    return true;
  }
  const invalid = pending && account?.authUrl && !url;
  return (
    <section className="otv-login-notice" data-testid="login-notice" data-state={notice} aria-live="polite">
      <strong>OpenDesign</strong>
      <div role="status">{invalid ? t.invalid_authorization_url : t[notice] ?? t.runtime}</div>
      {url && (
        <div>
          {account?.browserOpenFailed && <span>{t.browserFailed} </span>}
          <Button type="button" variant="ghost" size="sm" className="otv-login-reopen" data-testid="login-manual"
            onClick={() => authorize(() => window.open(url, '_blank', 'noopener,noreferrer'))}>
            {t.reopen} <RiArrowRightUpLine size={13} aria-hidden="true" />
          </Button>
        </div>
      )}
      {notice !== 'starting' && (
        <div className="otv-login-actions">
          <Button size="sm" variant="ghost" disabled={pending && !account?.loginId}
            data-testid="login-cancel" onClick={() => pending ? void cancel() : dismiss()}>
            {pending ? t.cancel : t.dismiss}
          </Button>
          {url ? <CopyLink key={account?.loginId} url={url} authorize={authorize} /> : (
            <Button size="sm" variant="secondary" data-testid="login-retry"
              onClick={() => pending && account?.loginId ? void cancel(true) : void retry()}>
              {pending ? t.restart : notice === 'timeout' ? t.renew : t.retry}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
