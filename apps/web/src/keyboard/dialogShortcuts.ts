import type { MenuActionId } from '../commands/menuActions';
import type { OristudioCpActionId } from '../lib/oristudioCpActions';
import { focusedByPointer } from './focusOrigin';
import { answeringDialog, handleShortcutKeyDown } from './shortcutDispatcher';
import {
  CONTEXT_SHORTCUT_SCOPES,
  type ShortcutDefaultsSource,
  type ShortcutOverrides,
  type ViewportShortcutId,
} from './shortcuts';

/**
 * A barrier dialog's own undo history, such as the Layer order dialog's
 * constraints. Undo and Redo act on it, not on the document behind, while its
 * dialog is on top.
 */
export interface ModalHistory {
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

export type ModalHistoryVerb = 'undo' | 'redo';

/** Each dialog's history, by the dialog's root (`role="dialog" aria-modal="true" data-shortcut-barrier`). */
const histories = new WeakMap<Element, ModalHistory>();

/**
 * Give the barrier dialog `root` a history that Undo and Redo act on while it is
 * the dialog on top, from both the keys (`handleDialogShortcutKeyDown`) and
 * the menu bar (`handleMenuAction`). Returns an unregister; call it on unmount.
 * A newer registration for the same root replaces an older one, whose
 * unregister then leaves it be.
 *
 * A dialog with no history registered keeps Undo and Redo refused while it is
 * open, menus included. Only the dialog on top counts: a dialog opened over
 * this one takes Undo and Redo away from it until it closes.
 */
export function registerModalHistory(root: Element, history: ModalHistory): () => void {
  histories.set(root, history);
  return () => {
    if (histories.get(root) === history) histories.delete(root);
  };
}

/** The history of the dialog on top, or null: no dialog is open, or the one on top keeps none. */
function topModalHistory(): ModalHistory | null {
  const top = answeringDialog();
  return (top && histories.get(top)) ?? null;
}

/**
 * What a barrier dialog that edits a crease pattern answers Edit's keys with.
 * One object for the dialog's life, whose functions read its latest state when
 * they are called. Undo and Redo are not here: they are its {@link ModalHistory}.
 */
export interface ModalShortcuts {
  /** A tool or a line type. Every one Edit has a key for comes here, and is claimed whether or not the dialog has that tool. */
  cpAction: (id: OristudioCpActionId) => unknown;
  /** A key of the view: false declines it, as Edit's own executor does (`ShortcutExecutors.viewport`). */
  viewport: (id: ViewportShortcutId) => boolean;
}

/** Each registered dialog's shortcuts, by its root, as `histories`. */
const shortcutsByRoot = new WeakMap<Element, ModalShortcuts>();

/**
 * Give the barrier dialog `root` Edit's keys, all of them, while it is the
 * dialog on top: they resolve as they do in Edit, with the user's bindings, and
 * go to `shortcuts`. A sheet or a popover open inside `root` leaves it on top;
 * another dialog over it does not. Returns an unregister, which leaves a newer
 * registration for the same root be.
 */
export function registerModalShortcuts(root: Element, shortcuts: ModalShortcuts): () => void {
  shortcutsByRoot.set(root, shortcuts);
  return () => {
    if (shortcutsByRoot.get(root) === shortcuts) shortcutsByRoot.delete(root);
  };
}

/**
 * Is this Space pressing a button that Tab reached in the dialog's bar or foot,
 * which its frame marks `data-dialog-verbs`? It presses it, as in every dialog.
 * After a click, and on any other button, Space is a tool's key, as in Edit.
 */
function pressesDialogVerb(event: KeyboardEvent): boolean {
  if (event.key !== ' ' || event.metaKey || event.ctrlKey || event.altKey) return false;
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  return (
    button !== null && button.closest('[data-dialog-verbs]') !== null && !focusedByPointer(button)
  );
}

/**
 * Undo or redo on the history of the dialog on top. True when it took a step;
 * false when that dialog keeps no history or has nothing to take.
 */
export function runModalHistory(verb: ModalHistoryVerb): boolean {
  const history = topModalHistory();
  if (!history) return false;
  if (verb === 'undo') {
    if (!history.canUndo()) return false;
    history.undo();
    return true;
  }
  if (!history.canRedo()) return false;
  history.redo();
  return true;
}

export interface DialogShortcutOptions {
  overrides?: ShortcutOverrides;
  defaultsSource?: ShortcutDefaultsSource;
  /** Where a chord goes once claimed: `handleMenuAction`, the menu bar's own route. */
  menu: (id: MenuActionId) => unknown;
}

/**
 * A key while a barrier dialog is open. The dialog on top resolves it, through
 * the same registry as the workspace (`insideBarrier`), but only while that
 * dialog registered shortcuts or keeps a history. Otherwise nothing claims it,
 * and the key does what it did before any dialog had keys of its own.
 *
 * A dialog with shortcuts can claim every key Edit does. One with only a
 * history can claim Undo and Redo (`inBarrierDialogs`). The menu bar's commands
 * go to `menu` either way, so a key and the menu bar take one route to the
 * dialog: `handleMenuAction`.
 */
export function handleDialogShortcutKeyDown(
  event: KeyboardEvent,
  options: DialogShortcutOptions
): boolean {
  const root = answeringDialog();
  if (!root) return false;
  const resolution = {
    overrides: options.overrides,
    defaultsSource: options.defaultsSource,
    insideBarrier: root,
  };
  const shortcuts = shortcutsByRoot.get(root);
  if (shortcuts) {
    if (pressesDialogVerb(event)) return false;
    return handleShortcutKeyDown(event, {
      ...resolution,
      scopeStack: [...CONTEXT_SHORTCUT_SCOPES],
      executors: {
        menu: options.menu,
        cpAction: shortcuts.cpAction,
        viewport: shortcuts.viewport,
      },
      answersEveryKey: true,
    });
  }
  if (!histories.has(root)) return false;
  return handleShortcutKeyDown(event, {
    ...resolution,
    scopeStack: ['global'],
    executors: { menu: options.menu },
  });
}
