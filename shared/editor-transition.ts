import type { EditorTransitionType } from './types.ts';

export function incomingTransition(type?: string): Exclude<EditorTransitionType, 'none'> | undefined {
  switch (type) {
    case 'fade':
    case 'dissolve':
    case 'wipeleft':
    case 'wiperight':
    case 'slideleft':
      return type;
  }
}

// The effect occupies the start of the incoming clip without moving either clip.
export function transitionDurationSec(previousSec: number, incomingSec: number, requestedSec = 0.5) {
  const duration = Number.isFinite(requestedSec) ? requestedSec : 0.5;
  return Math.max(0.1, Math.min(duration, previousSec * 0.45, incomingSec * 0.45));
}
