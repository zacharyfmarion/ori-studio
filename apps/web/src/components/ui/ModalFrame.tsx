import {
  useEffect,
  useState,
  useSyncExternalStore,
  type DragEventHandler,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, X } from 'lucide-react';
import {
  registerModalHistory,
  registerModalShortcuts,
  type ModalHistory,
  type ModalShortcuts,
} from '../../keyboard/dialogShortcuts';
import { IconButton } from './IconButton';
import { ModalLayerContext } from './modalLayer';
import { useToastsAbove } from './toastLift';
import { useModalDialog, type ReturnFocus } from './useModalDialog';
import styles from './ModalFrame.module.css';

/**
 * How big the dialog is on a screen wider than a phone:
 * - `form`: up to 560px wide, as tall as its content, up to 760px (Import CP);
 * - `workspace`: up to 1320 × 880, a fixed height its content lays out in
 *   (two canvases and an inspector);
 * - `viewport`: the whole window, less a 16px gutter, for an editor. When its
 *   bar runs out of room the title gives way before the detail. A phone on its
 *   side is wider than 720px and short: there it is the whole screen as well.
 *   The app's messages come up above its foot;
 * - `window`: nearly all of the window, up to 1960 × 1280, for a place with
 *   sections of its own (Settings). The whole screen on a phone, on its side
 *   too, and there its bar has a finger's height and centres its title.
 */
export type ModalFrameSize = 'form' | 'workspace' | 'viewport' | 'window';

/**
 * When the frame is the whole screen: below 720px wide, the References
 * browser's rule. `ModalFrame.module.css` asks the same in its media query,
 * which a test holds to this string.
 */
export const MODAL_FULL_SCREEN_QUERY = '(max-width: 720px)';

/** When a `window` frame is: on a short screen too, as a phone on its side is. Held to the stylesheets the same way. */
export const WINDOW_FULL_SCREEN_QUERY = '(max-width: 720px), (max-height: 500px)';

/** A media query to follow; one that never matches where they can't be asked. */
function following(query: string) {
  const ask = (): MediaQueryList | null =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query)
      : null;
  return {
    subscribe: (onChange: () => void): (() => void) => {
      const list = ask();
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    matches: () => ask()?.matches ?? false,
  };
}

const fullScreen = following(MODAL_FULL_SCREEN_QUERY);
const windowFullScreen = following(WINDOW_FULL_SCREEN_QUERY);

/**
 * Whether a modal frame is the whole screen now, following the window: for
 * a dialog that lays out differently there (one pane at a time, D6). False
 * where media queries can't be asked, so a headless render lays out wide.
 */
export function useModalFullScreen(size: ModalFrameSize = 'form'): boolean {
  const { subscribe, matches } = size === 'window' ? windowFullScreen : fullScreen;
  return useSyncExternalStore(subscribe, matches, () => false);
}

/**
 * How the body holds its content:
 * - `stack`: padded, one item under another, scrolling when it runs long;
 * - `fill`: the content takes the whole body and lays itself out, edge to edge.
 */
export type ModalFrameLayout = 'stack' | 'fill';

export interface ModalFrameProps {
  /** Names the dialog and its close button, and heads the bar. */
  title: string;
  /**
   * What heads the bar in place of the title, for a dialog that shows one
   * thing at a time: the section of Settings on a phone's screen.
   */
  heading?: string;
  /** Before the title, on a screen wider than a phone: a picture of what the dialog is. */
  icon?: ReactNode;
  /**
   * The way back to what the dialog showed before, at the bar's start. A
   * `window` on a phone keeps its place free without one, so the title is
   * centred either way.
   */
  back?: { label: string; onBack: () => void };
  /**
   * The id of the element in the body that says what the dialog is about,
   * its description to assistive tech (`aria-describedby`): for a dialog
   * whose body is a few sentences and its answers, so they are read with
   * its title when it opens. None by default.
   */
  describedBy?: string;
  /**
   * Right after the title, before any detail: a control that belongs with it
   * (a phone's pane switch). On a phone the title, the lead and the close
   * button keep one line: the title truncates first, then the lead shrinks.
   */
  lead?: ReactNode;
  /** After the title, quieter: what the dialog is about (a figure's name). */
  detail?: ReactNode;
  /** The bar's controls, at its end before the close button; on a phone, a row of their own under the title's. */
  tools?: ReactNode;
  size?: ModalFrameSize;
  layout?: ModalFrameLayout;
  /** The foot's note: what the dialog does. */
  footer?: ReactNode;
  /** The foot's verbs, at its end. */
  actions?: ReactNode;
  /** The close button, Escape unless {@link onEscape} says otherwise, and, unless {@link closeOnBackdrop} is false, a press on the backdrop. */
  onClose: () => void;
  /**
   * What Escape does: `onClose` when left out. A dialog whose Escape means
   * something else (the Layer order dialog clears the sentence it is
   * building) passes its own. The frame owns the key either way: it never
   * reaches the workspace behind.
   */
  onEscape?: () => void;
  /**
   * Whether a press on the backdrop closes the dialog (the default). A dialog
   * that holds work a stray press must not throw away (the Layer order
   * dialog's constraints) closes only by its own verbs and the close button.
   */
  closeOnBackdrop?: boolean;
  /** Focus goes back here when the dialog closes, if it is still in the document; a function is asked once, as it closes. */
  returnFocus: ReturnFocus;
  /**
   * The dialog's own undo history: Undo and Redo, from the keys and the menu
   * bar, act on it while the dialog is on top (`registerModalHistory`).
   * Without one they are refused while it is open.
   */
  history?: ModalHistory;
  /**
   * Edit's keys and the menus' commands, for a dialog that edits a crease
   * pattern (`registerModalShortcuts`). Make it once, reading the latest state
   * when it is called: another object is another registration.
   */
  shortcuts?: ModalShortcuts;
  /** A drag over any of the dialog, backdrop included: a dialog that takes a dropped file. */
  onDragOver?: DragEventHandler<HTMLDivElement>;
  onDragLeave?: DragEventHandler<HTMLDivElement>;
  onDrop?: DragEventHandler<HTMLDivElement>;
  /** The body. */
  children: ReactNode;
}

/**
 * A modal dialog's frame, mounted at the app root: a dimmed backdrop, and on
 * it a surface with a title bar, the body and a foot. Below 720px it is the
 * whole screen.
 *
 * A shortcut barrier with `useModalDialog`'s focus and Escape: no key aimed
 * inside it reaches the workspace behind, focus stays inside it and goes back
 * to `returnFocus` on close, and Escape (unless `onEscape` gives it another
 * job), the close button and a press on the backdrop (unless
 * `closeOnBackdrop` is false) call `onClose`.
 *
 * Over the surface it keeps a layer for what floats: a tool window, a popover
 * or a sheet of the dialog's own renders there (`useFloatingLayer`), over the
 * content and inside the dialog's focus.
 */
export function ModalFrame({
  title,
  heading = title,
  icon,
  back,
  describedBy,
  lead,
  detail,
  tools,
  size = 'form',
  layout = 'stack',
  footer,
  actions,
  onClose,
  onEscape,
  closeOnBackdrop = true,
  returnFocus,
  history,
  shortcuts,
  onDragOver,
  onDragLeave,
  onDrop,
  children,
}: ModalFrameProps) {
  const { t } = useTranslation();
  const { rootRef, documentRef, keepFocus } = useModalDialog(onEscape ?? onClose, returnFocus);

  useEffect(() => {
    const root = rootRef.current;
    if (!history || !root) return;
    return registerModalHistory(root, history);
  }, [history, rootRef]);

  useEffect(() => {
    const root = rootRef.current;
    if (!shortcuts || !root) return;
    return registerModalShortcuts(root, shortcuts);
  }, [shortcuts, rootRef]);

  /** Closes from a press outside: a field that has the keyboard first takes what was typed, as it does when it is left. */
  const closeFromOutside = () => {
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && rootRef.current?.contains(activeElement)) {
      activeElement.blur();
    }
    onClose();
  };

  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  useToastsAbove(size === 'viewport' ? foot : null);

  const head = (
    <>
      {back && (
        <IconButton size="sm" className={styles.back} aria-label={back.label} onClick={back.onBack}>
          <ChevronLeft size={20} />
        </IconButton>
      )}
      {icon !== undefined && (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      )}
      <span className={styles.title}>{heading}</span>
      {lead !== undefined && <div className={styles.lead}>{lead}</div>}
      {detail !== undefined && <span className={styles.detail}>{detail}</span>}
    </>
  );
  // A bar with a lead or tools lays out in rows on a phone: the title's line, then the tools.
  const rows = lead !== undefined || tools !== undefined;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      aria-describedby={describedBy}
      data-shortcut-barrier=""
      className={styles.backdrop}
      data-size={size}
      onMouseDown={closeOnBackdrop ? closeFromOutside : undefined}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div
        ref={documentRef}
        role="document"
        tabIndex={-1}
        className={styles.surface}
        data-size={size}
        onMouseDown={(event) => event.stopPropagation()}
        onBlur={keepFocus}
      >
        <ModalLayerContext.Provider value={layer}>
          <div className={styles.bar} data-rows={rows || undefined} data-dialog-verbs="">
            {rows ? <div className={styles.head}>{head}</div> : head}
            {tools !== undefined && <div className={styles.tools}>{tools}</div>}
            <IconButton
              size="sm"
              className={styles.close}
              aria-label={t('dialogs:common.closeNamed', 'Close {{name}}', { name: title })}
              onClick={onClose}
            >
              <X size={15} />
            </IconButton>
          </div>
          <div className={styles.body} data-layout={layout}>
            {children}
          </div>
          {(footer !== undefined || actions !== undefined) && (
            <div ref={setFoot} className={styles.footer} data-dialog-verbs="">
              {footer}
              {actions !== undefined && <div className={styles.actions}>{actions}</div>}
            </div>
          )}
        </ModalLayerContext.Provider>
      </div>
      <div ref={setLayer} className={styles.layer} data-modal-layer="" />
    </div>
  );
}
