import type { ShellSdk } from '@opendesignai/shell-sdk';
import type { Capabilities } from '@/platform/capabilities';

export function shellCapabilities(sdk: ShellSdk): Capabilities {
  return {
    session: sdk.session,
    billing: {
      getSummary: params => sdk.billing.getSummary(params),
      on: (event, listener) => sdk.billing.on(event, listener),
      openUpgrade: ({ hookId }) => sdk.billing.openCheckout({ hookId }),
    },
    models: sdk.models,
    auth: sdk.available('chrome@1') ? {
      login: () => sdk.chrome.requestSignIn({ mode: 'account' }),
    } : undefined,
  };
}

export function canvasGuard(sdk: ShellSdk, locale: string) {
  let guarded = false;
  const message = /^zh/i.test(locale) ? '画布有未保存的更改。' : 'The canvas has unsaved changes.';
  return (dirty: boolean) => {
    if (dirty === guarded || !sdk.available('chrome@1')) return;
    guarded = dirty;
    return sdk.chrome.setLeaveGuard({ guard: dirty ? { message } : null }).then(() => {});
  };
}
