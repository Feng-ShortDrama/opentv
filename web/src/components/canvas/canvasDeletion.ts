import type { AppState } from '@/store/useAppStore';

const dialogs = '[aria-modal="true"], dialog[open], [role="dialog"], [role="alertdialog"]';
const controls = [
  'button', 'a[href]', 'input', 'select', 'textarea', '[contenteditable]', 'video', 'audio',
  '[role="button"]', '[role="menuitem"]', '[role="option"]', '[role="textbox"]',
  '[role="combobox"]', '[role="slider"]', '[role="tab"]',
].join(', ');

export function isCanvasControl(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest(controls) || target.closest(dialogs));
}

// React Flow listens on document, including key presses outside the canvas and in portals.
export function canDeleteCanvasSelection(
  stage: HTMLElement | null,
  state: Pick<AppState, 'modal' | 'confirmation' | 'runReview' | 'filePreview'>,
) {
  if (!stage || state.modal || state.confirmation || state.runReview || state.filePreview) return false;
  const doc = stage.ownerDocument;
  const active = doc.activeElement;
  if (!active || isCanvasControl(active)) return false;
  if (active !== doc.body && active !== doc.documentElement && !stage.contains(active.closest('.react-flow'))) {
    return false;
  }
  return !Array.from(doc.querySelectorAll(dialogs)).some(el => el.checkVisibility({ visibilityProperty: true }));
}
