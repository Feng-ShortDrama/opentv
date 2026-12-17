import { app, dialog, Notification, shell, type MessageBoxOptions, type MessageBoxReturnValue } from 'electron';
import { BRAND } from '../../shared/brand.ts';
import { nativeStrings, type NativeLocale } from './i18n.ts';
import type { updateReadiness } from './updatePolicy.ts';
import type { createDesktopUpdates, UpdateOptions } from './updates.ts';

export function createUpdateDialogs({ show, currentLocale, stopping, readiness, messages }: {
  show: (options: MessageBoxOptions) => Promise<MessageBoxReturnValue>;
  currentLocale: () => NativeLocale;
  stopping: () => boolean;
  readiness: () => ReturnType<typeof updateReadiness>;
  messages: () => ReturnType<typeof createDesktopUpdates>['installMessages'];
}): Required<Pick<UpdateOptions, 'required' | 'notify'>> {
  let waitingForJobs: string | undefined;
  return {
    async required(version, ready, url, move) {
      const t = nativeStrings[currentLocale()];
      const state = await readiness();
      if (stopping()) return;
      const message = t.required(version);
      if (state === 'busy') {
        // Leave the canvas usable so the user can inspect or cancel stuck work.
        if (waitingForJobs !== version && Notification.isSupported()) {
          waitingForJobs = version;
          const notice = new Notification({
            title: message, silent: true,
            body: t.waiting,
          });
          notice.show();
        }
        return 'wait';
      }
      waitingForJobs = undefined;
      const install = state === 'idle' && ready;
      const { response } = await show({
        type: 'warning', message,
        detail: move ? messages()![currentLocale()].detail : state === 'unavailable' ? t.paused : install ? t.unsupportedVersion : t.retryRequired,
        buttons: [install ? t.saveRestart : t.recheck, t.downloadManually, t.quit + '…'],
        defaultId: 0, cancelId: 2,
      });
      if (stopping()) return;
      if (response === 0) return install ? 'restart' : 'retry';
      if (response === 1) {
        await shell.openExternal(url).catch(() => dialog.showErrorBox(BRAND.displayName, url));
      } else {
        // Escape also reaches this path. Never exit or launch a browser implicitly.
        const confirm = await show({
          type: 'question', message: t.confirmQuit,
          buttons: [t.cancel, t.quit], defaultId: 0, cancelId: 0,
        });
        if (confirm.response === 1) app.quit();
      }
      return 'wait';
    },
    async notify(notice) {
      if (stopping()) return;
      const t = nativeStrings[currentLocale()];
      const details = {
        move: messages()?.[currentLocale()].detail,
        current: t.current(app.getVersion()),
        development: t.development,
        unsupported: t.unsupported,
        failed: t.failed,
        download: t.download,
        open: t.open,
      };
      await show({
        type: 'info',
        message: notice === 'move' ? messages()![currentLocale()].title :
          notice === 'current' ? t.upToDate : t.checkFailed,
        detail: details[notice],
        buttons: [t.ok],
        defaultId: 0,
        cancelId: 0,
      });
    },
  };
}
