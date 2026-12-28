import { ownsPrimaryChords } from '../keyboard/shortcutDispatcher';

/**
 * Is focus in a field that types, where Undo, Redo, Cut, Copy, Paste and
 * Select All act on its text rather than the document? The keyboard runtime's
 * answer ({@link ownsPrimaryChords}), asked of whatever has focus now.
 */
export function focusOwnsTextEditing(): boolean {
  if (typeof document === 'undefined') return false;
  return ownsPrimaryChords(document.activeElement);
}

/**
 * Calls `onChange` whenever {@link focusOwnsTextEditing} may have changed, and
 * returns the unsubscribe.
 *
 * It calls once focus has settled, not while it moves: `focusout` fires before
 * the next element has focus, so stepping from one field to the next would
 * otherwise read as leaving both. While a field has focus it also calls after
 * every change to the document, because WebKit fires no `focusout` when a
 * focused field is removed, as when a tool's options panel closes around its
 * own ratio field.
 */
export function subscribeTextEditingFocus(onChange: () => void): () => void {
  let subscribed = true;
  let removal: MutationObserver | null = null;
  const watchForRemoval = () => {
    const editing = focusOwnsTextEditing();
    if (editing && !removal) {
      removal = new MutationObserver(changed);
      removal.observe(document, { childList: true, subtree: true });
    } else if (!editing && removal) {
      removal.disconnect();
      removal = null;
    }
  };
  const changed = () => {
    if (!subscribed) return;
    watchForRemoval();
    onChange();
  };
  const settle = () => queueMicrotask(changed);
  document.addEventListener('focusin', settle);
  document.addEventListener('focusout', settle);
  watchForRemoval();
  return () => {
    subscribed = false;
    document.removeEventListener('focusin', settle);
    document.removeEventListener('focusout', settle);
    removal?.disconnect();
    removal = null;
  };
}
