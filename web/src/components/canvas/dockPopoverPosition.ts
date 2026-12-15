export type DockPopoverAlign = 'start' | 'end';
export type DockPopoverPlacement = 'top' | 'bottom';

export interface DockPopoverRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface DockPopoverLayoutInput {
  triggerRect: DockPopoverRect;
  popoverSize: { width: number; height: number };
  viewport: { width: number; height: number };
  align: DockPopoverAlign;
  preferredPlacement?: DockPopoverPlacement;
  gap?: number;
  margin?: number;
  preferredMaxHeight?: number;
}

export interface DockPopoverLayoutResult {
  placement: DockPopoverPlacement;
  left: number;
  top?: number;
  bottom?: number;
  maxWidth: number;
  maxHeight: number;
}

/**
 * Computes fixed viewport coordinates for a NodeParamDock popover so it never
 * clips against ancestor overflow containers or any viewport edge.
 * Prefers opening above the trigger (matching the dock design), flips below
 * when space above is insufficient and space below is larger, and clamps both
 * horizontal bounds and max-height to fit cleanly inside the viewport.
 */
export function computeDockPopoverLayout(
  input: DockPopoverLayoutInput,
): DockPopoverLayoutResult {
  const gap = input.gap ?? 8;
  const margin = input.margin ?? 12;
  const viewportWidth = Math.max(200, input.viewport.width);
  const viewportHeight = Math.max(200, input.viewport.height);

  const maxWidth = Math.max(160, Math.floor(viewportWidth - margin * 2));
  const preferredMaxHeight =
    input.preferredMaxHeight ??
    Math.max(140, Math.min(360, Math.floor(viewportHeight * 0.54)));

  const effectiveWidth = Math.min(Math.max(1, input.popoverSize.width), maxWidth);
  const rawLeft =
    input.align === 'end'
      ? input.triggerRect.right - effectiveWidth
      : input.triggerRect.left;
  const maxLeft = Math.max(margin, viewportWidth - margin - effectiveWidth);
  const left = Math.round(Math.max(margin, Math.min(rawLeft, maxLeft)));

  const availAbove = Math.max(0, Math.floor(input.triggerRect.top - gap - margin));
  const availBelow = Math.max(
    0,
    Math.floor(viewportHeight - input.triggerRect.bottom - gap - margin),
  );
  const desiredHeight = Math.min(
    Math.max(1, Math.ceil(input.popoverSize.height)),
    preferredMaxHeight,
  );

  // Stay on 'bottom' once flipped while still comfortably fitting below so dynamic
  // height changes (e.g. typing in model search) do not jump back and forth.
  const keepBottom =
    input.preferredPlacement === 'bottom' &&
    (availBelow >= desiredHeight || availBelow >= availAbove);
  const shouldFlipBottom =
    keepBottom || (availAbove < desiredHeight && availBelow > availAbove);

  if (shouldFlipBottom) {
    const clampedTop = Math.round(
      Math.max(margin, Math.min(input.triggerRect.bottom + gap, viewportHeight - margin - 60)),
    );
    const remainingBelow = Math.max(60, Math.floor(viewportHeight - clampedTop - margin));
    return {
      placement: 'bottom',
      left,
      top: clampedTop,
      maxWidth,
      maxHeight: Math.min(preferredMaxHeight, remainingBelow),
    };
  }

  const rawBottom = viewportHeight - (input.triggerRect.top - gap);
  const clampedBottom = Math.round(
    Math.max(margin, Math.min(rawBottom, viewportHeight - margin - 60)),
  );
  const remainingAbove = Math.max(60, Math.floor(viewportHeight - clampedBottom - margin));
  return {
    placement: 'top',
    left,
    bottom: clampedBottom,
    maxWidth,
    maxHeight: Math.min(preferredMaxHeight, remainingAbove),
  };
}
