import type { AppState } from '@/store/useAppStore';
import { shortcutOverlaySelector } from '@/utils/projectShortcuts';

const overlays = shortcutOverlaySelector + ', .otv-dock-expanded-backdrop';
const controls = [
  'button', 'a[href]', 'input', 'select', 'textarea', 'video', 'audio',
  '[role="button"]', '[role="menuitem"]', '[role="option"]', '[role="textbox"]',
  '[role="combobox"]', '[role="slider"]', '[role="tab"]',
].join(', ');

export function isCanvasControl(target: EventTarget | null) {
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return target instanceof Element && Boolean(target.closest(controls) || target.closest(overlays));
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
  return !Array.from(doc.querySelectorAll(overlays)).some(el =>
    el.checkVisibility?.({ visibilityProperty: true }) ?? true);
}

export function guardCanvasDeletion(stage: HTMLElement | null, getState: () => AppState) {
  if (!stage) return;
  // React Flow clears box selection on document even if onBeforeDelete vetoes deletion.
  const root = stage.ownerDocument.documentElement;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    if (!canDeleteCanvasSelection(stage, getState())) event.stopPropagation();
  };
  root.addEventListener('keydown', onKeyDown);
  return () => root.removeEventListener('keydown', onKeyDown);
}
