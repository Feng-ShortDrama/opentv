type ShortcutKey = Pick<KeyboardEvent,
  'key' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'repeat' | 'isComposing' | 'defaultPrevented'
>;

export function projectShortcut(
  event: ShortcutKey,
  target: Pick<HTMLElement, 'tagName' | 'isContentEditable'> | null,
  dialogOpen: boolean,
): 'new-project' | 'link-folder' | null {
  if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey ||
      event.defaultPrevented || event.repeat || event.isComposing || dialogOpen) return null;
  if (target?.isContentEditable || (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return null;
  switch (event.key.toLowerCase()) {
    case 'n': return 'new-project';
    case 'o': return 'link-folder';
    default: return null;
  }
}
