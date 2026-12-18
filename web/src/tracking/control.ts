// Keep attribution inside a single event dispatch. Never associate a request
// with the last click by time, since parallel jobs and polling share a tab.
interface Activation {
  event: Event;
  id: string;
  control: string;
  reported: boolean;
}

let pending: Activation | undefined;
let explicitId: string | undefined;
let listening = false;

export function currentActionId() {
  return explicitId ?? (pending?.event.eventPhase ? pending.id : undefined);
}

// Capture the ID before an await and restore only for synchronous dispatch
// of the specific request. Do not retain the scope while a Promise settles.
export function withAction<T>(id: string | undefined, dispatch: () => T): T {
  const previous = explicitId;
  explicitId = id;
  try {
    return dispatch();
  } finally {
    explicitId = previous;
  }
}

export function clickAttribution() {
  if (!pending?.event.eventPhase) return {};
  pending.reported = true;
  return { control_id: pending.control, action_id: pending.id };
}

export function observeControls(
  enabled: () => boolean,
  uuid: () => string,
  prepareFallback: (control: string, id: string) => () => void,
) {
  if (listening || typeof window === 'undefined' || !window.addEventListener) return;
  listening = true;
  window.addEventListener('click', event => {
    if (!enabled() || !event.isTrusted || !(event.target instanceof Element)) return;
    const target = event.target.closest('[data-otv-control],button,a[href],summary,[role="button"],[role="tab"],[role="menuitem"],[role="switch"],input[type="checkbox"],input[type="radio"]');
    if (!target || target.matches(':disabled,[aria-disabled="true"]')) return;
    const key = target.getAttribute('data-otv-control');
    const control = key && /^[a-f0-9]{12}$/.test(key) && target.getAttribute('data-tracert-spm-c') === 'control' &&
      target.getAttribute('data-tracert-spm-d') === key ? key : 'unmapped';
    const activation = { event, control, id: uuid(), reported: false };
    pending = activation;
    const fallback = prepareFallback(control, activation.id);
    // React handlers (including stopPropagation) run after window capture.
    // A microtask can run between native listeners, so defer to the next task.
    setTimeout(() => {
      if (pending === activation) pending = undefined;
      if (!activation.reported && enabled()) fallback();
    }, 0);
  }, true);
}
