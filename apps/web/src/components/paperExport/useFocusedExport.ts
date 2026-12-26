import { useEffect, useRef } from 'react';
import { isTopmostDialog } from '../../keyboard/shortcutDispatcher';

/**
 * For a page's Export button: Enter exports at the remembered options in one
 * keystroke, since focus moves to it the first time there is something to
 * export, unless the reader has already moved it off the dialog's own frame.
 */
export function useFocusedExport(canExport: boolean, active = true) {
  const ref = useRef<HTMLButtonElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !canExport || !active) return;
    done.current = true;
    const dialog = ref.current?.closest('[role="dialog"]') ?? null;
    if (!isTopmostDialog(dialog)) return;
    const focused = document.activeElement;
    // Still outside it where there was something to export from the start: the
    // dialog takes focus only once its page is in it.
    if (focused?.getAttribute('role') === 'document' || !dialog?.contains(focused))
      ref.current?.focus();
  }, [canExport, active]);
  return ref;
}
