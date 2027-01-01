import { useCallback, useEffect, useRef, type FocusEvent, type RefObject } from 'react';
import {
  isOpenLayerTarget,
  isShortcutEditingTarget,
  isTopmostDialog,
  topmostModalDialog,
  usesEscape,
} from '../../keyboard/shortcutDispatcher';

/**
 * What a dialog opening now gives focus back to when it closes: what has
 * focus — or, when that is a menu's row, which goes with its menu, the button
 * that opened the menu (`aria-labelledby` names it, as Radix's menus do).
 * Null when there is nothing to go back to.
 */
export function dialogOpener(): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const menu = active.closest('[role="menu"]');
  if (!menu) return active;
  const trigger = document.getElementById(menu.getAttribute('aria-labelledby') ?? '');
  return trigger instanceof HTMLElement && trigger.tabIndex >= 0 ? trigger : null;
}

/**
 * Where focus goes when a dialog closes: an element, or a function for one
 * that is only known by then (the card the dialog made).
 */
export type ReturnFocus = HTMLElement | null | (() => HTMLElement | null);

export interface ModalDialog {
  /** The dialog: `role="dialog" aria-modal="true" data-shortcut-barrier`, its backdrop. */
  rootRef: RefObject<HTMLDivElement | null>;
  /** The surface inside it, `role="document" tabIndex={-1}`: where focus rests. */
  documentRef: RefObject<HTMLDivElement | null>;
  /** The surface's `onBlur`: focus a field let go of comes back to the surface rather than to `<body>`. */
  keepFocus: (event: FocusEvent<HTMLElement>) => void;
}

/**
 * What a modal dialog does with focus and Escape, for a dialog that is a
 * shortcut barrier (`data-shortcut-barrier`): no key aimed inside it reaches
 * the workspace behind, so it owns them.
 *
 * - Its surface takes focus as it opens — and a moment later, if a menu that
 *   opened it took focus back as it closed — and back when a field lets go of
 *   it (NumberField blurs itself on Enter and Escape), so focus is never on
 *   `<body>` — outside the barrier — with the dialog up.
 * - Focus stays inside it: Tab from its last control comes round to its
 *   first and Shift+Tab from its first to its last, and focus that lands
 *   outside anyway (a click on the page behind, a programmatic move) is taken
 *   back — but not from an open layer of its own (a Select's list), nor while
 *   another dialog is on top. A sheet open inside it counts as its own: focus
 *   stays in the sheet, and Escape is the sheet's.
 * - Alt+← and Alt+→, the browser's Back and Forward on Windows and Linux, go
 *   nowhere from it.
 * - Escape is the house pattern (`useCpToolsTrigger`, the View drawer): capture
 *   on `window`, ahead of the workspace's own Escape, standing down while a
 *   control that uses Escape holds it (a number field reverts, an open Select
 *   closes; a checkbox does nothing with it, so it does not count) and while
 *   another dialog is open over this one, whose Escape it is. `onEscape`
 *   decides what it does.
 * - Focus goes back to `returnFocus` when the dialog closes, if it is still in
 *   the document. A function is asked once, as it closes.
 */
export function useModalDialog(onEscape: () => void, returnFocus: ReturnFocus): ModalDialog {
  const rootRef = useRef<HTMLDivElement>(null);
  const documentRef = useRef<HTMLDivElement>(null);
  const escape = useRef(onEscape);
  const returnTo = useRef(returnFocus);
  useEffect(() => {
    escape.current = onEscape;
    returnTo.current = returnFocus;
  });

  useEffect(() => {
    const settle = () => {
      if (!rootRef.current?.contains(document.activeElement))
        documentRef.current?.focus({ preventScroll: true });
    };
    settle();
    // A menu row that opened the dialog: the menu's own focus trap still holds
    // focus as the dialog mounts, and drops it on <body> as the menu closes,
    // a moment later. Take it then.
    const timer = window.setTimeout(settle, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        wrapTab(event, rootRef.current, documentRef.current);
        return;
      }
      if (isHistoryChord(event)) {
        // Alt+← / → is the browser's Back / Forward on Windows and Linux: a
        // key pressed in a dialog must not leave the page under it. Not a
        // field's: there it moves by word on a Mac.
        if (dialogOnTopIn(rootRef.current) && !isShortcutEditingTarget(event.target))
          event.preventDefault();
        return;
      }
      if (event.key !== 'Escape') return;
      if (usesEscape(event.target) || isOpenLayerTarget(event.target)) return;
      if (!isTopmostDialog(rootRef.current)) return;
      event.preventDefault();
      event.stopPropagation();
      escape.current();
    };
    const onFocusIn = (event: Event) => {
      const root = rootRef.current;
      if (!root || !dialogOnTopIn(root)) return;
      if (event.target instanceof Node && root.contains(event.target)) return;
      if (isOpenLayerTarget(event.target)) return;
      // Kept from what it landed on: a field that selects its text as it is
      // focused takes focus back in Safari, and the two would go on for ever.
      event.stopPropagation();
      surfaceOnTop(root, documentRef.current)?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, []);

  // Only as it closes: were it to follow `returnFocus`, a function written
  // inline would throw focus out of the dialog on every render.
  useEffect(
    () => () => {
      const target = returnTo.current;
      const element = typeof target === 'function' ? target() : target;
      if (element?.isConnected) element.focus();
    },
    []
  );

  const keepFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    // Focus moving within the dialog, or into a portalled layer of it (an
    // open Select), names where it went; a field blurring itself names
    // nowhere, and the browser parks focus on <body>.
    if (event.relatedTarget !== null) return;
    const takeBack = () => {
      const active = document.activeElement;
      if (active === null || active === document.body) {
        surfaceOnTop(rootRef.current, documentRef.current)?.focus({ preventScroll: true });
      }
    };
    // Neither is a page in a frame of the dialog named, and it has the focus only after this.
    if (rootRef.current?.querySelector('iframe')) window.setTimeout(takeBack, 0);
    else queueMicrotask(takeBack);
  }, []);

  return { rootRef, documentRef, keepFocus };
}

/**
 * Tab goes round inside the dialog `rootRef` holds while it is on top, and
 * comes back into it from the page behind. For a dialog that places its own
 * focus and answers its own Escape; `useModalDialog` does this and those.
 */
export function useTabStaysInside(rootRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') wrapTab(event, rootRef.current, null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [rootRef]);
}

/** The dialog on top, when it is `root` or one open inside it (a sheet in its layer); null for any other. */
function dialogOnTopIn(root: HTMLElement | null): Element | null {
  const top = topmostModalDialog();
  return root && top && root.contains(top) ? top : null;
}

/** Where focus rests: `surface`, or the surface of the sheet open inside the dialog. */
function surfaceOnTop(root: HTMLElement | null, surface: HTMLElement | null): HTMLElement | null {
  const top = dialogOnTopIn(root);
  if (!top || top === root) return surface;
  return (
    top.querySelector<HTMLElement>('[role="document"][tabindex]') ?? tabbableIn(top)[0] ?? surface
  );
}

/** Alt+← or Alt+→ and no other modifier: the browser's Back or Forward on Windows and Linux. */
function isHistoryChord(event: KeyboardEvent): boolean {
  return (
    event.altKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  );
}

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

/**
 * The controls Tab stops at inside `scope`, in document order. With none it is
 * all of them: `FloatingPortal` takes its own out of the tab order while focus
 * is outside it, and puts them back once focus is on one.
 */
function tabbableIn(scope: Element): HTMLElement[] {
  const shown = [...scope.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (element) => !element.closest('[hidden], [inert]')
  );
  const stops = shown.filter((element) => element.tabIndex >= 0);
  return stops.length > 0 ? stops : shown;
}

/**
 * Tab inside the dialog on top, at either end of its controls: round to the
 * other end, so focus never leaves for the page behind it. With a sheet open
 * inside the dialog, that is the sheet, and Tab from behind it goes into it.
 * An open layer outside the dialog (a Select's list) keeps its own Tab.
 */
function wrapTab(
  event: KeyboardEvent,
  root: HTMLElement | null,
  surface: HTMLElement | null
): void {
  const top = dialogOnTopIn(root);
  if (!root || !top || !(event.target instanceof Node)) return;
  if (!root.contains(event.target) && isOpenLayerTarget(event.target)) return;
  const tabbable = tabbableIn(top);
  const first = tabbable[0];
  const last = tabbable.at(-1);
  if (!first || !last) return;
  const at = event.target;
  const leaving =
    !top.contains(at) ||
    (event.shiftKey
      ? at === first || at === surfaceOnTop(root, surface) || at === top
      : at === last);
  if (!leaving) return;
  event.preventDefault();
  (event.shiftKey ? last : first).focus();
}
